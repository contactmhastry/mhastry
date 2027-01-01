import pytest

from app.services.semantic_match import semantic_match_score


def test_identical_vectors():
    assert semantic_match_score(
        [1.0, 0.0], [1.0, 0.0]
    ) == 100


def test_unrelated_vectors():
    assert semantic_match_score(
        [1.0, 0.0], [0.0, 1.0]
    ) == 0


def test_related_vectors():
    score = semantic_match_score(
        [1.0, 0.0], [0.8, 0.6]
    )
    assert score == 80


def test_invalid_dimensions():
    with pytest.raises(ValueError):
        semantic_match_score(
            [1.0, 0.0], [1.0]
        )


def test_zero_vector():
    with pytest.raises(ValueError):
        semantic_match_score(
            [0.0, 0.0], [1.0, 0.0]
        )