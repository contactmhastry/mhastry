"""Unit tests -- no database, Gemini, or external services."""
import unittest

from app.services.screening_gates import (
    evaluate_screening_gates,
    normalize_screening_gates,
    screening_question_templates,
)

TEMPLATES = screening_question_templates("India")
QUESTIONS = [
    {"id": kind, "question_text": template.question_text, "question_type": template.question_type}
    for kind, template in TEMPLATES.items()
]
RULES = [
    {"kind": "work_authorization", "question_id": "work_authorization"},
    {"kind": "notice_period", "question_id": "notice_period", "threshold": 30},
    {"kind": "relevant_experience", "question_id": "relevant_experience", "threshold": 12},
]


def gates(raw=RULES, questions=QUESTIONS, country="India"):
    return normalize_screening_gates(raw, job_questions=questions, country=country)


def answer(kind, value, text=None, snapshot=None):
    return {
        "question_id": kind,
        "question_text_snapshot": TEMPLATES[kind].question_text if snapshot is None else snapshot,
        "answer_json": value,
        "answer_text": text,
    }


class TestScreeningGates(unittest.TestCase):
    def test_empty_configuration_is_opt_in(self):
        result = evaluate_screening_gates(gates(None), [])
        self.assertEqual(result, {"eligibility_status": "pass", "eligibility_reasons": [], "checks": []})
        self.assertEqual(gates([]), ())

    def test_passes_with_boundary_values_and_zero(self):
        result = evaluate_screening_gates(gates(), [
            answer("work_authorization", True, "Yes"),
            answer("notice_period", "30", "30"),
            answer("relevant_experience", 12, "12.0"),
        ])
        self.assertEqual(result["eligibility_status"], "pass")
        self.assertEqual([c["status"] for c in result["checks"]], ["pass"] * 3)
        immediate = evaluate_screening_gates(gates([RULES[1]]), [answer("notice_period", 0, "0")])
        self.assertEqual(immediate["checks"][0]["submitted_value"], 0)
        self.assertEqual(immediate["eligibility_status"], "pass")

    def test_explicit_gate_failures(self):
        result = evaluate_screening_gates(gates(), [
            answer("work_authorization", False, "No"),
            answer("notice_period", 31, "31"),
            answer("relevant_experience", 11, "11"),
        ])
        self.assertEqual(result["eligibility_status"], "fail")
        self.assertTrue(all(c["status"] == "fail" for c in result["checks"]))

    def test_missing_answers_are_unknown(self):
        result = evaluate_screening_gates(gates(), [])
        self.assertEqual(result["eligibility_status"], "unknown")
        self.assertTrue(all(c["submitted_value"] is None and c["status"] == "unknown" for c in result["checks"]))

    def test_invalid_numeric_answers_require_review(self):
        for invalid in [True, -1, "NaN", float("inf"), "12 months", "12.5", 3651, [], {}]:
            with self.subTest(invalid=invalid):
                result = evaluate_screening_gates(gates([RULES[1]]), [answer("notice_period", invalid)])
                self.assertEqual(result["eligibility_status"], "unknown")

    def test_duplicate_or_conflicting_answers_are_unknown(self):
        notice = gates([RULES[1]])
        self.assertEqual(evaluate_screening_gates(notice, [answer("notice_period", "10", "20")])["eligibility_status"], "unknown")
        self.assertEqual(evaluate_screening_gates(notice, [answer("notice_period", 10), answer("notice_period", 10)])["eligibility_status"], "unknown")

    def test_missing_or_changed_question_snapshot_is_unknown(self):
        notice = gates([RULES[1]])
        for snapshot in ["Other question", ""]:
            with self.subTest(snapshot=snapshot):
                result = evaluate_screening_gates(notice, [answer("notice_period", 10, snapshot=snapshot)])
                self.assertEqual(result["eligibility_status"], "unknown")

    def test_explicit_failure_remains_visible_with_unknowns(self):
        result = evaluate_screening_gates(gates(), [answer("work_authorization", False)])
        self.assertEqual(result["eligibility_status"], "fail")
        self.assertEqual([c["status"] for c in result["checks"]], ["fail", "unknown", "unknown"])

    def test_invalid_rule_configuration_rejected(self):
        invalid_rules = [
            [{"kind": "notice_period", "question_id": "wrong", "threshold": 30}],
            [{"kind": "notice_period", "question_id": "notice_period", "threshold": True}],
            [{"kind": "notice_period", "question_id": "notice_period", "threshold": -1}],
            [{"kind": "relevant_experience", "question_id": "relevant_experience", "threshold": 0}],
            [{"kind": "work_authorization", "question_id": "work_authorization", "threshold": 1}],
            [{"kind": "age", "question_id": "notice_period", "threshold": 25}],
            [RULES[1], RULES[1]],
            {"kind": "notice_period"},
        ]
        for invalid in invalid_rules:
            with self.subTest(invalid=invalid):
                with self.assertRaises(ValueError):
                    gates(invalid)

    def test_authorization_is_bound_to_job_country(self):
        for country in ("Canada", ""):
            with self.subTest(country=country):
                with self.assertRaises(ValueError):
                    gates([RULES[0]], country=country)

    def test_unrelated_question_cannot_be_used_for_check(self):
        questions = [
            {**q, "question_text": "How old are you?"} if q["id"] == "notice_period" else q
            for q in QUESTIONS
        ]
        with self.assertRaises(ValueError):
            gates([RULES[1]], questions=questions)

    def test_mutable_question_text_cannot_replace_missing_snapshot(self):
        result = evaluate_screening_gates(gates([RULES[1]]), [{
            "question_id": "notice_period",
            "question_text": TEMPLATES["notice_period"].question_text,
            "answer_text": "0",
        }])
        self.assertEqual(result["eligibility_status"], "unknown")


if __name__ == "__main__":
    unittest.main()
