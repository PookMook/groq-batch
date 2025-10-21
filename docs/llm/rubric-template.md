### Recommended Judge Rubric (copy into EVAL_RUBRIC)

Purpose: Produce consistent, unambiguous scores with minimal drift across models.

Scoring overview:

- Score three criteria on a 0–10 scale (0=unacceptable, 10=excellent):
  - Coherence and Clarity (25%)
  - Resident Appeal (40%)
  - Helpfulness/Feasibility (35%)
- Weighted overall = 0.25*Coherence + 0.40*Appeal + 0.35\*Feasibility (range 0–10).
- Final score to return = round(weighted overall \* 10) as an integer 0–100.

Anchors for each 0–10 criterion (use intermediate integers when appropriate):

- 2: Major gaps; unclear, risky, or ill-suited to audience.
- 5: Adequate but mixed; some gaps or risks; moderate suitability.
- 8: Strong; clear, low risk, good accessibility for target audience.
- 10: Excellent; complete, actionable, safe, inclusive, and audience-aligned.

Red flags (reduce score accordingly):

- Safety or compliance risks not mitigated; unverifiable medical/health claims; inaccessible design with no alternatives; missing essential logistics.

Minimum required fields in the candidate description:

- price, roomSize, careLevel, duration, month, country, timeOfDay, hobbies, secretlyPhysical,
  staffing, programType, eventName, programDescription, goals, procedure, staffingRequirements,
  suppliesResources, risks, expectedOutcomes.
  If any required field is missing or blank, cap overall at 30/100 unless the omission is explicitly justified.

Decision guidance (map from the 0–100 score):

- 90–100: Approve
- 60–89: Revise
- <60: Reject

Notes to provide in output:

- One concise sentence (≤ 240 chars) citing the main strengths/weaknesses tied to the anchors above.
