"""Controlled check: production Stage 2.5 checkpoint responds to different tensors."""

from __future__ import annotations

import hashlib
from pathlib import Path

import numpy as np
import torch

from ssri_model.inference.checkpoint import load_inference_checkpoint
from ssri_model.ml.constants import CHANNEL_COUNT


def main() -> None:
    ckpt = Path(
        r"c:\Users\LENOVO\Documents\MrBusoye\ssri\data\outputs\training\models"
        r"\ssri-model-1c8de63cd3\best.pt"
    )
    model, payload = load_inference_checkpoint(str(ckpt), device=torch.device("cpu"))
    model.eval()
    manifest = payload.get("dataset_manifest") or {}
    print("dataset_name", manifest.get("name"))
    print("dataset_version", manifest.get("version"))

    rng = np.random.default_rng(0)
    a = rng.normal(0.0, 0.2, size=(1, CHANNEL_COUNT, 64, 64)).astype(np.float32)
    b = rng.normal(2.0, 1.5, size=(1, CHANNEL_COUNT, 64, 64)).astype(np.float32)
    b[:, 0] += 5.0

    def run(x: np.ndarray) -> dict[str, np.ndarray]:
        t = torch.from_numpy(x)
        with torch.no_grad():
            logits = model(t)
            probs = torch.sigmoid(logits)[0].cpu().numpy()
        # Assess MC path uses spatial mean over the tile (see run_mc_dropout).
        spatial_mean = probs.mean(axis=(1, 2))
        cy, cx = probs.shape[-2] // 2, probs.shape[-1] // 2
        centre = probs[:, cy, cx]
        return {
            "spatial_mean": spatial_mean,
            "centre": centre,
            "logits_mean": logits[0].mean(dim=(1, 2)).cpu().numpy(),
        }

    ra, rb, rc = run(a), run(b), run(a)
    print("A_spatial_mean_probs", np.round(ra["spatial_mean"], 4))
    print("B_spatial_mean_probs", np.round(rb["spatial_mean"], 4))
    print("A_centre_probs", np.round(ra["centre"], 4))
    print("B_centre_probs", np.round(rb["centre"], 4))
    print("A_repeat_same", bool(np.allclose(ra["spatial_mean"], rc["spatial_mean"])))
    print(
        "A_equals_B_spatial_mean",
        bool(np.allclose(ra["spatial_mean"], rb["spatial_mean"])),
    )
    print(
        "max_abs_spatial_mean_delta",
        float(np.max(np.abs(ra["spatial_mean"] - rb["spatial_mean"]))),
    )
    print(
        "max_abs_centre_delta",
        float(np.max(np.abs(ra["centre"] - rb["centre"]))),
    )
    print("hashA", hashlib.sha256(a.tobytes()).hexdigest()[:16])
    print("hashB", hashlib.sha256(b.tobytes()).hexdigest()[:16])

    c = np.full((1, CHANNEL_COUNT, 64, 64), 0.5, dtype=np.float32)
    d = np.full((1, CHANNEL_COUNT, 64, 64), -0.5, dtype=np.float32)
    rc2, rd2 = run(c), run(d)
    print("const_0.5_spatial_mean", np.round(rc2["spatial_mean"], 4))
    print("const_m0.5_spatial_mean", np.round(rd2["spatial_mean"], 4))
    print(
        "const_tensors_differ",
        not np.allclose(rc2["spatial_mean"], rd2["spatial_mean"]),
    )
    print(
        "note",
        "Assess scores use tile spatial-mean probabilities, not the query pixel alone.",
    )


if __name__ == "__main__":
    main()
