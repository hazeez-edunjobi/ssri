"""Dataset registration and training orchestration on top of Stage 2.5."""

from __future__ import annotations

import hashlib
import uuid
from datetime import datetime, timezone
from pathlib import Path

from ssri_model.manual_training.csv_import import (
    CsvFeatureOnly,
    convert_csv_dataset,
    looks_like_csv_bundle,
)
from ssri_model.manual_training.exceptions import ManualTrainingError
from ssri_model.manual_training.ingest import ingest_zip_bytes
from ssri_model.manual_training.validation import validate_training_dataset
from ssri_model.manual_training.registry import ModelRegistry
from ssri_model.manual_training.runner import run_manual_training
from ssri_model.manual_training.storage import TrainingStorage
from ssri_model.manual_training.upload_limits import reject_if_upload_too_large
from ssri_model.platform.models import DatasetVersion, PlatformModel
from ssri_model.platform.store import MemoryPlatformStore, PlatformError


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _owned_dataset(store: MemoryPlatformStore, *, dataset_id: str, user_id: str, is_admin: bool):
    dataset = store.get_dataset(dataset_id)
    if dataset is None or (dataset.user_id != user_id and not is_admin):
        raise PlatformError("Dataset not found.", code="NOT_FOUND", status=404)
    if dataset.user_id != user_id and not is_admin:
        raise PlatformError("Dataset not found.", code="NOT_FOUND", status=404)
    return dataset


def register_dataset_zip(
    store: MemoryPlatformStore,
    *,
    output_root: str,
    user_id: str,
    dataset_id: str,
    filename: str,
    content: bytes | None = None,
    upload_path: Path | str | None = None,
    crs: str = "",
) -> DatasetVersion:
    """Register a platform dataset version from bytes or a disk-spooled upload path.

    Prefer ``upload_path`` for Stage 2.5 ZIP uploads so production does not load
    the entire archive into RAM (classic ``/training/.../upload`` already spools).
    """
    from ssri_model.manual_training.ingest import ingest_zip_path

    dataset = store.get_dataset(dataset_id)
    if dataset is None or dataset.user_id != user_id:
        raise PlatformError("Dataset not found.", code="NOT_FOUND", status=404)

    path = Path(upload_path) if upload_path is not None else None
    if content is None and path is None:
        raise PlatformError("Upload content is missing.", code="UPLOAD_EMPTY", status=400)
    if content is None:
        assert path is not None
        try:
            reject_if_upload_too_large(path.stat().st_size)
        except ManualTrainingError as exc:
            raise PlatformError(exc.message, code=exc.code, status=413) from exc
    else:
        try:
            reject_if_upload_too_large(len(content))
        except ManualTrainingError as exc:
            raise PlatformError(exc.message, code=exc.code, status=413) from exc

    lowered = filename.lower()
    is_csv_bundle = False
    if lowered.endswith(".csv"):
        is_csv_bundle = True
    elif lowered.endswith(".zip"):
        if content is not None:
            is_csv_bundle = looks_like_csv_bundle(filename, content)
        elif path is not None:
            # Peek names only — do not load a Stage 2.5 archive into RAM.
            import zipfile

            if not zipfile.is_zipfile(path):
                raise PlatformError(
                    "The uploaded file is not a valid zip archive.",
                    code="INVALID_ZIP",
                    status=400,
                )
            try:
                with zipfile.ZipFile(path) as archive:
                    names = [
                        item.replace("\\", "/")
                        for item in archive.namelist()
                        if not item.endswith("/")
                    ]
            except zipfile.BadZipFile as exc:
                raise PlatformError(
                    "The uploaded file is not a valid zip archive.",
                    code="INVALID_ZIP",
                    status=400,
                ) from exc
            lowered_names = [name.lower() for name in names]
            if not any(name.endswith("manifest.json") for name in lowered_names):
                is_csv_bundle = any(name.endswith(".csv") for name in lowered_names)
    if is_csv_bundle:
        csv_bytes = content if content is not None else path.read_bytes()  # type: ignore[union-attr]
        return _register_csv(
            store,
            output_root=output_root,
            user_id=user_id,
            dataset=dataset,
            dataset_id=dataset_id,
            filename=filename,
            content=csv_bytes,
            crs=crs,
        )
    if not lowered.endswith(".zip"):
        raise PlatformError(
            "Upload a .zip of a Stage 2.5 dataset (manifest.json, statistics.json, train/, validation/). "
            "Screenshots and unsupported survey exports are not training data.",
            code="UNSUPPORTED_UPLOAD",
            status=400,
        )

    storage = TrainingStorage(output_root)
    staging = storage.create_dataset(name=dataset.name, description=dataset.description)
    try:
        if path is not None:
            _record, preview = ingest_zip_path(
                storage,
                staging.dataset_id,
                filename=filename,
                zip_path=path,
            )
            file_size = path.stat().st_size
            digest = hashlib.sha256()
            with path.open("rb") as handle:
                while True:
                    chunk = handle.read(1024 * 1024)
                    if not chunk:
                        break
                    digest.update(chunk)
            content_sha = digest.hexdigest()
        else:
            assert content is not None
            _record, preview = ingest_zip_bytes(
                storage,
                staging.dataset_id,
                filename=filename,
                content=content,
            )
            file_size = len(content)
            content_sha = hashlib.sha256(content).hexdigest()
    except ManualTrainingError as exc:
        status = 413 if exc.code in {
            "UPLOAD_TOO_LARGE",
            "ZIP_TOO_LARGE_EXPANDED",
            "ZIP_BOMB",
            "ZIP_TOO_MANY_FILES",
        } else 400
        raise PlatformError(exc.message, code=exc.code, status=status) from exc
    version_number = store.next_version_number(dataset_id)
    version_id = str(uuid.uuid4())
    safe_name = _safe_object_name(filename)
    object_path = f"{user_id}/{dataset_id}/{version_id}/{safe_name}"
    upload_object = getattr(store, "upload_dataset_object", None)
    if upload_object is not None:
        object_bytes = path.read_bytes() if path is not None else (content or b"")
        upload_object(path=object_path, content=object_bytes)
    preview_payload = preview.to_dict()
    preview_payload["extracted_root"] = staging.root_path
    version = DatasetVersion(
        id=version_id,
        dataset_id=dataset_id,
        version=version_number,
        storage_path=object_path,
        file_name=Path(filename).name,
        file_size=file_size,
        content_sha256=content_sha,
        crs=preview.crs,
        width=(preview.spatial_size or {}).get("width"),
        height=(preview.spatial_size or {}).get("height"),
        channel_count=preview.channel_count,
        resolution_m=preview.resolution_m,
        validation_status=preview.validation_status,
        validation_errors=list(preview.errors),
        preview=preview_payload,
        created_at=_now(),
    )
    store.add_version(version)
    store.add_activity(
        user_id=user_id,
        action="dataset_uploaded",
        resource_type="dataset_version",
        resource_id=version.id,
        metadata={"name": dataset.name, "version": version.version, "file_name": version.file_name},
    )
    store.add_activity(
        user_id=user_id,
        action="dataset_validated" if preview.validation_status == "passed" else "dataset_validation_failed",
        resource_type="dataset_version",
        resource_id=version.id,
        metadata={"status": preview.validation_status},
    )
    return version


def execute_platform_training(
    store: MemoryPlatformStore,
    *,
    output_root: str,
    run_id: str,
    epochs: int | None = None,
) -> None:
    """Train with the existing Stage 2.5 runner. Never marks a model scientifically validated."""
    run = store.get_run(run_id)
    if run is None:
        return
    if run.status in {"COMPLETED", "FAILED", "CANCELLED"}:
        return
    version = store.get_version(run.dataset_version_id)
    dataset = store.get_dataset(run.dataset_id)
    if version is None or dataset is None:
        run.status = "FAILED"
        run.error_message = "The dataset version for this run is no longer available."
        run.completed_at = _now()
        store.save_run(run)
        return
    if version.validation_status != "passed":
        run.status = "FAILED"
        run.error_message = "Training could not start because the dataset version did not pass validation."
        run.completed_at = _now()
        store.save_run(run)
        store.add_activity(
            user_id=run.user_id,
            action="training_failed",
            resource_type="training_run",
            resource_id=run.id,
            metadata={"name": run.name},
        )
        return

    resolved_epochs = int(epochs) if epochs is not None else 5
    if resolved_epochs < 1:
        resolved_epochs = 1
    if resolved_epochs > 500:
        resolved_epochs = 500

    run.status = "TRAINING"
    run.started_at = run.started_at or _now()
    store.save_run(run)
    storage = TrainingStorage(output_root)
    registry = ModelRegistry(storage)
    try:
        result = run_manual_training(
            storage=storage,
            registry=registry,
            dataset_id=_ensure_manual_dataset(storage, version),
            run_id=f"platform_{run.id[:8]}",
            job_id=run.job_id,
            epochs=resolved_epochs,
            batch_size=2,
            learning_rate=1e-3,
            seed=run.seed,
            model_name=run.name,
            device="cpu",
        )
    except Exception as exc:  # noqa: BLE001
        message = getattr(exc, "message", None) or (
            "Training failed while preparing or fitting the model."
        )
        run.status = "FAILED"
        run.error_message = str(message)
        run.completed_at = _now()
        run.scientific_validation_status = "NOT_VALIDATED"
        store.save_run(run)
        store.add_activity(
            user_id=run.user_id,
            action="training_failed",
            resource_type="training_run",
            resource_id=run.id,
            metadata={"name": run.name},
        )
        return

    run.status = "EVALUATING"
    store.save_run(run)
    metrics = dict(result.get("metrics") or {})
    metrics["epochs_requested"] = resolved_epochs
    run.metrics = metrics
    run.status = "COMPLETED"
    run.completed_at = _now()
    run.scientific_validation_status = "NOT_VALIDATED"
    store.save_run(run)
    channel_count = int(result.get("channels") or version.channel_count or 13)
    schema_version = "v1" if channel_count <= 13 else "v2"
    metrics["registry_model_id"] = str(result.get("model_id") or "")
    metrics["channel_schema_version"] = schema_version
    model = store.add_model(
        PlatformModel(
            id=str(uuid.uuid4()),
            user_id=run.user_id,
            training_run_id=run.id,
            dataset_id=run.dataset_id,
            dataset_version_id=run.dataset_version_id,
            version=store.next_model_version(run.user_id),
            name=str(result.get("model_name") or run.name),
            checkpoint_path=str(result.get("checkpoint_path") or ""),
            metrics=metrics,
            feature_channels=channel_count,
            scientific_validation_status="NOT_VALIDATED",
            created_at=_now(),
        )
    )
    run.model_id = model.id
    store.save_run(run)
    store.add_activity(
        user_id=run.user_id,
        action="training_completed",
        resource_type="training_run",
        resource_id=run.id,
        metadata={"name": run.name, "model_version": model.version},
    )
    store.add_activity(
        user_id=run.user_id,
        action="model_created",
        resource_type="model",
        resource_id=model.id,
        metadata={"version": model.version, "name": model.name},
    )


def _register_csv(
    store: MemoryPlatformStore,
    *,
    output_root: str,
    user_id: str,
    dataset,
    dataset_id: str,
    filename: str,
    content: bytes,
    crs: str,
) -> DatasetVersion:
    storage = TrainingStorage(output_root)
    staging = storage.create_dataset(name=dataset.name, description=dataset.description)
    analysis: dict = {}
    try:
        analysis = convert_csv_dataset(
            Path(staging.root_path),
            filename=filename,
            content=content,
            crs=crs,
            dataset_name=dataset.name,
        )
        preview = validate_training_dataset(staging.root_path)
        status = preview.validation_status
        errors = list(preview.errors)
        extracted = staging.root_path
        crs_value = preview.crs
        width = (preview.spatial_size or {}).get("width")
        height = (preview.spatial_size or {}).get("height")
        channels = preview.channel_count
        resolution = preview.resolution_m
    except CsvFeatureOnly as exc:
        analysis = exc.analysis
        status = "failed"
        errors = [exc.message]
        extracted = ""
        crs_value = analysis.get("crs")
        grid = analysis.get("grid") or {}
        width = grid.get("width")
        height = grid.get("height")
        channels = None
        resolution = analysis.get("x_spacing")
    except ManualTrainingError as exc:
        status = 413 if exc.code == "UPLOAD_TOO_LARGE" else 400
        raise PlatformError(exc.message, code=exc.code, status=status) from exc
    version_id = str(uuid.uuid4())
    safe_name = _safe_object_name(filename)
    object_path = f"{user_id}/{dataset_id}/{version_id}/{safe_name}"
    upload_object = getattr(store, "upload_dataset_object", None)
    if upload_object is not None:
        upload_object(path=object_path, content=content)
    preview_payload = {"csv_analysis": analysis, "extracted_root": extracted}
    version = DatasetVersion(
        id=version_id,
        dataset_id=dataset_id,
        version=store.next_version_number(dataset_id),
        storage_path=object_path,
        file_name=Path(filename).name,
        file_size=len(content),
        content_sha256=hashlib.sha256(content).hexdigest(),
        crs=crs_value,
        width=width,
        height=height,
        channel_count=channels,
        resolution_m=resolution,
        validation_status=status,
        validation_errors=errors,
        preview=preview_payload,
        created_at=_now(),
    )
    store.add_version(version)
    store.add_activity(
        user_id=user_id,
        action="dataset_uploaded",
        resource_type="dataset_version",
        resource_id=version.id,
        metadata={"name": dataset.name, "version": version.version, "file_name": version.file_name, "source_format": "csv"},
    )
    store.add_activity(
        user_id=user_id,
        action="dataset_validated" if status == "passed" else "dataset_validation_failed",
        resource_type="dataset_version",
        resource_id=version.id,
        metadata={"status": status},
    )
    return version


def _safe_object_name(filename: str) -> str:
    name = Path(filename).name.replace("\\", "_").replace("/", "_")
    cleaned = "".join(ch if ch.isalnum() or ch in "._-" else "_" for ch in name)
    return cleaned or "dataset.zip"


def _ensure_manual_dataset(storage: TrainingStorage, version: DatasetVersion) -> str:
    """Point a manual-training dataset record at an already extracted Stage 2.5 tree."""
    record = storage.create_dataset(name=f"platform-{version.version}")
    extracted = str((version.preview or {}).get("extracted_root") or "")
    record.root_path = extracted or version.storage_path
    record.validation_status = "passed"
    storage.save_dataset(record)
    return record.dataset_id
