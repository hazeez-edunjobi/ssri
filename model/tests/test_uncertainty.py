"""Tests for uncertainty quantification."""

from __future__ import annotations

import numpy as np
import torch

from ssri_model.architecture import SSRIModel, SSRIModelConfig
from ssri_model.ml.constants import CHANNEL_COUNT, SUPPORTED_LABELS
from ssri_model.uncertainty import (
    ConfidenceTier,
    DomainCentroid,
    HazardUncertainty,
    REASON_NO_DROPOUT_MODULES,
    REASON_ZERO_VARIANCE,
    UncertaintyConfig,
    assess_from_mc_samples,
    assign_confidence_tier,
    build_template_explanation,
    cosine_similarity,
    count_active_dropout_modules,
    embedding_from_features,
    empirical_credible_interval,
    gradient_feature_attribution,
    normalize_similarity,
    resolve_interval_availability,
    run_mc_dropout,
    samples_effectively_deterministic,
)


def test_assessment_result_default_notes_have_no_confidence_band_claim() -> None:
    from ssri_model.uncertainty import AssessmentResult

    result = AssessmentResult(assessment_id="assess-notestest01", hazard_profiles=())
    notes = " ".join(result.to_dict()["notes"])
    assert "confidence bands" not in notes.lower()
    assert "relative susceptibility rankings" in notes
    assert "NOT_VALIDATED" in notes


def _tiny_model() -> SSRIModel:
    return SSRIModel(SSRIModelConfig(base_channels=8, dropout=0.2))


def test_mc_dropout_produces_multiple_samples() -> None:
    model = _tiny_model()
    features = torch.randn(1, CHANNEL_COUNT, 16, 16)
    samples = run_mc_dropout(
        model,
        features,
        config=UncertaintyConfig(mc_samples=11, dropout_p=0.2, seed=0),
    )
    assert samples.shape == (11, model.num_classes)


def test_empirical_intervals_are_ordered() -> None:
    rng = np.random.default_rng(0)
    values = rng.normal(loc=0.4, scale=0.1, size=200)
    ci80 = empirical_credible_interval(values, level=0.80)
    ci95 = empirical_credible_interval(values, level=0.95)
    assert ci80.lower <= ci80.upper
    assert ci95.lower <= ci80.lower
    assert ci95.upper >= ci80.upper


def test_mc_dropout_seeded_is_deterministic() -> None:
    model = _tiny_model()
    features = torch.randn(1, CHANNEL_COUNT, 8, 8)
    cfg = UncertaintyConfig(mc_samples=5, dropout_p=0.3, seed=123)
    a = run_mc_dropout(model, features, config=cfg)
    b = run_mc_dropout(model, features, config=cfg)
    np.testing.assert_allclose(a, b)


def test_domain_centroid_and_similarity() -> None:
    centroid = DomainCentroid(vector=np.zeros(CHANNEL_COUNT), count=0)
    emb = np.ones(CHANNEL_COUNT)
    centroid.update(emb)
    sim = normalize_similarity(cosine_similarity(emb, centroid.vector))
    assert 0.0 <= sim <= 1.0
    assert sim > 0.9


def test_confidence_tier_extrapolation() -> None:
    cfg = UncertaintyConfig()
    tier = assign_confidence_tier(
        interval_width=0.05,
        domain_similarity=0.1,
        config=cfg,
    )
    assert tier == ConfidenceTier.EXTRAPOLATION_WARNING


def test_assessment_result_from_samples() -> None:
    samples = np.array(
        [
            [0.2, 0.3, 0.1],
            [0.25, 0.35, 0.12],
            [0.22, 0.28, 0.11],
            [0.21, 0.33, 0.15],
        ]
    )
    result = assess_from_mc_samples(
        samples,
        hazard_names=SUPPORTED_LABELS,
        domain_similarity=0.8,
        domain_similarity_calibrated=True,
        assessment_id="a-1",
        primary_drivers_by_class={0: ["ndvi", "slope"], 1: ["twi"], 2: ["clay"]},
        dropout_modules=2,
    )
    assert len(result.hazard_profiles) == 3
    payload = result.to_dict()
    assert payload["assessment_id"] == "a-1"
    assert payload["hazard_profiles"][0]["uncertainty_intervals_available"] is True
    assert payload["hazard_profiles"][0]["credible_interval_80"] is not None
    assert payload["hazard_profiles"][0]["credible_interval_80"][0] <= (
        payload["hazard_profiles"][0]["credible_interval_80"][1]
    )


def test_zero_dropout_modules_marks_intervals_unavailable() -> None:
    model = SSRIModel(SSRIModelConfig(base_channels=8, dropout=0.0))
    assert count_active_dropout_modules(model) == 0
    features = torch.randn(1, CHANNEL_COUNT, 8, 8)
    samples = run_mc_dropout(
        model, features, config=UncertaintyConfig(mc_samples=8, seed=1)
    )
    assert samples_effectively_deterministic(samples)
    available, reason = resolve_interval_availability(
        dropout_modules=0, samples=samples
    )
    assert available is False
    assert reason == REASON_NO_DROPOUT_MODULES
    result = assess_from_mc_samples(
        samples,
        hazard_names=SUPPORTED_LABELS,
        domain_similarity=None,
        domain_similarity_calibrated=False,
        dropout_modules=0,
    )
    for profile in result.hazard_profiles:
        payload = profile.to_dict()
        assert payload["uncertainty_intervals_available"] is False
        assert payload["credible_interval_80"] is None
        assert payload["credible_interval_95"] is None
        assert payload["uncertainty_unavailable_reason"] == REASON_NO_DROPOUT_MODULES
        assert isinstance(payload["point_estimate"], float)


def test_zero_variance_with_dropout_modules_marks_unavailable() -> None:
    samples = np.array([[0.4, 0.5, 0.6], [0.4, 0.5, 0.6], [0.4, 0.5, 0.6]])
    available, reason = resolve_interval_availability(
        dropout_modules=3, samples=samples
    )
    assert available is False
    assert reason == REASON_ZERO_VARIANCE
    result = assess_from_mc_samples(
        samples,
        hazard_names=SUPPORTED_LABELS,
        domain_similarity=0.9,
        domain_similarity_calibrated=True,
        dropout_modules=3,
    )
    assert result.hazard_profiles[0].credible_interval_80 is None
    assert result.hazard_profiles[0].uncertainty_intervals_available is False


def test_stochastic_dropout_model_has_nonzero_interval_width() -> None:
    model = _tiny_model()
    assert count_active_dropout_modules(model) > 0
    features = torch.randn(1, CHANNEL_COUNT, 16, 16)
    samples = run_mc_dropout(
        model,
        features,
        config=UncertaintyConfig(mc_samples=20, dropout_p=0.3, seed=7),
    )
    available, reason = resolve_interval_availability(
        dropout_modules=count_active_dropout_modules(model),
        samples=samples,
    )
    assert available is True
    assert reason is None
    result = assess_from_mc_samples(
        samples,
        hazard_names=SUPPORTED_LABELS,
        domain_similarity=0.8,
        domain_similarity_calibrated=True,
        dropout_modules=count_active_dropout_modules(model),
    )
    widths = [
        p.credible_interval_80.width()
        for p in result.hazard_profiles
        if p.credible_interval_80 is not None
    ]
    assert widths and max(widths) > 0.0


def test_uncalibrated_domain_similarity_nulls_score() -> None:
    samples = np.array([[0.2, 0.3, 0.1], [0.25, 0.35, 0.12]])
    result = assess_from_mc_samples(
        samples,
        hazard_names=SUPPORTED_LABELS,
        domain_similarity=None,
        domain_similarity_calibrated=False,
    )
    for profile in result.hazard_profiles:
        assert profile.domain_similarity_score is None
        assert profile.confidence_tier == ConfidenceTier.LOW


def test_template_explanation_omits_risk_classes_and_false_uncertainty() -> None:
    """Regression for assess-b4906314c56870a6-style synthetic checkpoint honesty."""
    profiles = (
        HazardUncertainty(
            hazard_type="subsidence",
            point_estimate=0.588,
            credible_interval_80=None,
            credible_interval_95=None,
            domain_similarity_score=None,
            confidence_tier=ConfidenceTier.LOW,
            primary_drivers=(
                "relative_relief",
                "ndvi",
                "gravity",
                "magnetics",
                "iron_oxide_index",
            ),
            uncertainty_intervals_available=False,
            uncertainty_unavailable_reason=REASON_NO_DROPOUT_MODULES,
        ),
        HazardUncertainty(
            hazard_type="landslide",
            point_estimate=0.524,
            credible_interval_80=None,
            credible_interval_95=None,
            domain_similarity_score=None,
            confidence_tier=ConfidenceTier.LOW,
            primary_drivers=(
                "relative_relief",
                "ndvi",
                "gravity",
                "magnetics",
                "iron_oxide_index",
            ),
            uncertainty_intervals_available=False,
            uncertainty_unavailable_reason=REASON_NO_DROPOUT_MODULES,
        ),
    )
    text = build_template_explanation(profiles, intervals_available=False)
    assert "0.588" in text
    assert "0.524" in text
    assert "relative susceptibility" in text.lower()
    assert "NOT_VALIDATED" in text
    assert "gradient magnitude" in text.lower()
    assert "unavailable" in text.lower()
    assert "attribution and uncertainty outputs" not in text.lower()
    assert "primary contributing features" not in text.lower()
    assert "(low)" not in text.lower()
    assert "(moderate)" not in text.lower()
    assert "(high)" not in text.lower()


def test_gradient_attribution_returns_ranked_channels() -> None:
    model = _tiny_model()
    features = torch.randn(1, CHANNEL_COUNT, 8, 8)
    ranked = gradient_feature_attribution(model, features, class_index=0)
    assert len(ranked) == CHANNEL_COUNT
    assert ranked[0][1] >= ranked[-1][1]


def test_embedding_from_features_shape() -> None:
    features = torch.randn(2, CHANNEL_COUNT, 4, 4)
    emb = embedding_from_features(features)
    assert emb.shape == (CHANNEL_COUNT,)
