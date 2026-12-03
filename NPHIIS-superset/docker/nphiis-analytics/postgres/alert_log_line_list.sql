-- Alert Log line list on Postgres: one row per alert (the Alert Triage form, alert-rumor-log.json,
-- filled on mobile or in the admin portal's Alert Log).
--
-- Mobile saves each alert as a Patient with identifier system 'alert-rumor-log' and one
-- Observation per answer, coded by linkId. The latest value per code is pivoted per patient,
-- as in vhf_line_list.sql. Choice answers are stored as display text ("Yes", "Male").
-- Alert ID is only the standard Alert Log ID; the old free-text 'alert-identifier' answer held names.
-- Alerts saved before the form was reorganised use older codes (alert-name, alert-location,
-- alert-signs-symptoms); they are read as a fallback so those rows are not empty.
-- "Form" says which form an alert was saved with: 'Alert Triage' (event, risk level, recommended
-- action) or 'Earlier Alert Log' (patient, exposure, specimen). Answers that tick several options
-- are stored as one text ("Fever, Rash").
-- The pipeline writes missing values as '', hence the NULLIFs.
-- Column names avoid plain three-word names and SQL keywords: Superset rejects those in
-- table charts as sub-queries.
WITH alerts AS (
  SELECT p.id AS patient_id,
         MAX(CASE WHEN i.system = 'alert-rumor-log' THEN NULLIF(i.value, '') END) AS alert_uuid,
         -- The standard Alert Log ID (e.g. KEN-NAI-EME-2026-ALR-001), assigned by hie-auth.
         MAX(CASE WHEN i.system = 'http://hie.org/identifiers/ALERT_LOG_ID' THEN NULLIF(i.value, '') END) AS alert_log_id
  FROM public.patient_flat_pg p
  JOIN public.patient_identifier_pg i ON i.id = p.id
  WHERE p.active IS DISTINCT FROM false
  GROUP BY p.id
  HAVING MAX(CASE WHEN i.system = 'alert-rumor-log' THEN 1 ELSE 0 END) = 1
),
obs_norm AS (
  SELECT o.patient_id,
         NULLIF(o.code, '') AS code,
         COALESCE(NULLIF(o.value_string, ''), NULLIF(o.value_cc_text, ''),
                  NULLIF(o.value_cc_display, ''), SUBSTRING(NULLIF(o.value_datetime, '') FROM 1 FOR 10),
                  NULLIF(o.value_integer, ''), NULLIF(o.value_boolean, ''),
                  NULLIF(o.value_quantity, '')) AS val,
         NULLIF(o.last_updated, '')::timestamptz AS lu,
         NULLIF(o.issued, '')::timestamptz AS issued,
         o.id AS obs_id
  FROM public.observation_flat_pg o
  WHERE o.patient_id IN (SELECT patient_id FROM alerts)
),
obs_latest AS (
  SELECT patient_id, code, val FROM (
    SELECT patient_id, code, val,
           ROW_NUMBER() OVER (PARTITION BY patient_id, code
                              ORDER BY lu DESC NULLS LAST, issued DESC NULLS LAST, obs_id COLLATE "C") rn
    FROM obs_norm
    WHERE code IS NOT NULL
  ) x WHERE rn = 1
),
o AS (
  SELECT patient_id AS o_patient_id,
    MAX(CASE WHEN code = 'alert-date'                THEN val END) AS alert_date,
    MAX(CASE WHEN code = 'alert-source-type'         THEN val END) AS source,
    MAX(CASE WHEN code = 'alert-source-type-other'   THEN val END) AS source_other,
    MAX(CASE WHEN code = 'alert-facility'            THEN val END) AS reporting_facility,
    MAX(CASE WHEN code = 'alert-reporter-name'       THEN val END) AS reporter,
    MAX(CASE WHEN code = 'alert-reporter-mobile'     THEN val END) AS reporter_phone,
    MAX(CASE WHEN code = '486402457213'              THEN val END) AS family_name,
    MAX(CASE WHEN code = '873240407472'              THEN val END) AS given_names,
    MAX(CASE WHEN code = 'alert-name'                THEN val END) AS legacy_name,
    MAX(CASE WHEN code = '929966324957'              THEN val END) AS sex,
    MAX(CASE WHEN code = '492731638700'              THEN val END) AS age_years,
    MAX(CASE WHEN code = '185726989867'              THEN val END) AS age_months,
    MAX(CASE WHEN code = 'alert-home-country'        THEN val END) AS residence_country,
    MAX(CASE WHEN code = 'a4-county'                 THEN val END) AS res_county,
    MAX(CASE WHEN code = 'a3-sub-county'             THEN val END) AS res_subcounty,
    MAX(CASE WHEN code = 'a2-ward'                   THEN val END) AS res_ward,
    MAX(CASE WHEN code = 'alert-village'             THEN val END) AS village,
    MAX(CASE WHEN code = 'alert-location'            THEN val END) AS legacy_location,
    MAX(CASE WHEN code = 'alert-mobile'              THEN val END) AS phone,
    MAX(CASE WHEN code = 'alert-vital-status'        THEN val END) AS vital_status,
    MAX(CASE WHEN code = 'alert-hcw'                 THEN val END) AS hcw,
    MAX(CASE WHEN code = 'alert-hcw-facility'        THEN val END) AS hcw_facility,
    MAX(CASE WHEN code = 'alert-hcw-role'            THEN val END) AS hcw_role,
    MAX(CASE WHEN code = 'alert-onset-date'          THEN val END) AS onset_date,
    MAX(CASE WHEN code = 'alert-true-onset-date'     THEN val END) AS true_onset_date,
    MAX(CASE WHEN code = 'alert-fever'               THEN val END) AS fever,
    MAX(CASE WHEN code = 'alert-headache'            THEN val END) AS headache,
    MAX(CASE WHEN code = 'alert-chills'              THEN val END) AS chills,
    MAX(CASE WHEN code = 'alert-weakness'            THEN val END) AS weakness,
    MAX(CASE WHEN code = 'alert-joint-pain'          THEN val END) AS joint_pain,
    MAX(CASE WHEN code = 'alert-fatigue'             THEN val END) AS fatigue,
    MAX(CASE WHEN code = 'alert-muscle-pain'         THEN val END) AS muscle_pain,
    MAX(CASE WHEN code = 'alert-diarrhoea'           THEN val END) AS diarrhoea,
    MAX(CASE WHEN code = 'alert-nose-bleeding'       THEN val END) AS nose_bleeding,
    MAX(CASE WHEN code = 'alert-vomiting'            THEN val END) AS vomiting,
    MAX(CASE WHEN code = 'alert-unexplained-bleeding' THEN val END) AS unexplained_bleeding,
    MAX(CASE WHEN code = 'alert-signs-symptoms'      THEN val END) AS legacy_symptoms,
    MAX(CASE WHEN code = 'alert-known-case-contact'  THEN val END) AS known_contact,
    MAX(CASE WHEN code = 'alert-known-case-name'     THEN val END) AS known_case,
    MAX(CASE WHEN code = 'alert-travelled'           THEN val END) AS travelled,
    MAX(CASE WHEN code = 'alert-travel-from'         THEN val END) AS travel_from,
    MAX(CASE WHEN code = 'alert-travel-mode'         THEN val END) AS travel_mode,
    MAX(CASE WHEN code = 'alert-travel-mode-other'   THEN val END) AS travel_mode_other,
    MAX(CASE WHEN code = 'alert-sample-collected'    THEN val END) AS sample_taken,
    MAX(CASE WHEN code = 'alert-meets-case-definition' THEN val END) AS meets_definition,
    MAX(CASE WHEN code = 'alert-specimen-date'       THEN val END) AS specimen_date,
    MAX(CASE WHEN code = 'alert-specimen-type'       THEN val END) AS specimen_type,
    MAX(CASE WHEN code = 'alert-specimen-type-other' THEN val END) AS specimen_type_other,
    MAX(CASE WHEN code = 'alert-investigator-name'   THEN val END) AS investigator,
    MAX(CASE WHEN code = 'alert-investigation-date'  THEN val END) AS investigation_date,
    MAX(CASE WHEN code = 'alert-description'         THEN val END) AS comments,
    -- Alert Triage form.
    MAX(CASE WHEN code = 'alert-time'                THEN val END) AS alert_time,
    MAX(CASE WHEN code = 'alert-received-by'         THEN val END) AS received_by,
    MAX(CASE WHEN code = 'alert-mode'                THEN val END) AS report_mode,
    MAX(CASE WHEN code = 'alert-first-noticed'       THEN val END) AS first_noticed,
    MAX(CASE WHEN code = 'alert-suspected-cases'     THEN val END) AS suspected_cases,
    MAX(CASE WHEN code = 'alert-deaths'              THEN val END) AS deaths,
    MAX(CASE WHEN code = 'alert-symptoms'            THEN val END) AS triage_symptoms,
    MAX(CASE WHEN code = 'alert-symptoms-other'      THEN val END) AS triage_symptoms_other,
    MAX(CASE WHEN code = 'alert-confirmed'           THEN val END) AS confirmed,
    MAX(CASE WHEN code = 'alert-confirmed-source'    THEN val END) AS confirmed_source,
    MAX(CASE WHEN code = 'alert-concerns'            THEN val END) AS concerns,
    MAX(CASE WHEN code = 'alert-likelihood'          THEN val END) AS likelihood,
    MAX(CASE WHEN code = 'alert-impact'              THEN val END) AS impact,
    MAX(CASE WHEN code = 'alert-risk-level'          THEN val END) AS risk_level,
    MAX(CASE WHEN code = 'alert-actions'             THEN val END) AS actions,
    MAX(CASE WHEN code = 'alert-remarks'             THEN val END) AS remarks,
    MAX(CASE WHEN code = 'alert-officer-name'        THEN val END) AS officer,
    -- Where the alert was logged from (Reporting Site group, same codes as the VHF form).
    MAX(CASE WHEN code IN ('294367770999','294367770999_county','294367770999_sub_county','294367770999_national') THEN val END) AS site_county,
    MAX(CASE WHEN code IN ('819946803642','819946803642_county','819946803642_sub_county','819946803642_national') THEN val END) AS site_subcounty
  FROM obs_latest
  GROUP BY patient_id
)
SELECT
  {% if cache_key_wrapper is defined %}{% set _ = cache_key_wrapper('pii:' ~ (can_view_pii()|string)) %}{% endif %}
  CASE WHEN {{ can_view_pii() | tojson }} THEN a.patient_id END AS "Patient ID",
  a.alert_log_id                                       AS "Alert ID",
  CASE WHEN COALESCE(o.risk_level, o.report_mode, o.received_by, o.first_noticed) IS NOT NULL
       THEN 'Alert Triage' ELSE 'Earlier Alert Log' END AS "Form",
  nphiis.to_date_safe(o.alert_date)                    AS "Date Alerted",
  SUBSTRING(o.alert_time FROM 1 FOR 5)                 AS "Time Received",
  o.received_by                                        AS "Received By",
  o.report_mode                                        AS "Mode",
  DATE_TRUNC('week', nphiis.to_date_safe(o.alert_date))::date AS "Epi Week",
  COALESCE(NULLIF(o.source_other, ''), o.source)       AS "Source",
  COALESCE(o.reporting_facility, o.legacy_location)    AS "Reported By",
  o.reporter                                           AS "Reporter",
  CASE WHEN {{ can_view_pii() | tojson }} THEN o.reporter_phone END AS "Reporter Phone",
  CASE WHEN {{ can_view_pii() | tojson }} THEN COALESCE(NULLIF(BTRIM(CONCAT_WS(' ', o.given_names, o.family_name)), ''), o.legacy_name) END AS "Patient Name",
  o.sex                                                AS "Sex",
  COALESCE(o.age_years::numeric, ROUND(o.age_months::numeric / 12, 1)) AS "Age",
  o.age_months::numeric                                AS "Age Months",
  o.residence_country                                  AS "Country",
  o.res_county                                         AS "County",
  o.res_subcounty                                      AS "Sub County",
  o.res_ward                                           AS "Ward",
  CASE WHEN {{ can_view_pii() | tojson }} THEN o.village END AS "Village",
  CASE WHEN {{ can_view_pii() | tojson }} THEN o.phone END AS "Phone",
  o.vital_status                                       AS "Vital Status",
  o.hcw                                                AS "HCW",
  o.hcw_facility                                       AS "HCW Facility",
  o.hcw_role                                           AS "HCW Role",
  nphiis.to_date_safe(o.onset_date)                    AS "Onset Date",
  nphiis.to_date_safe(o.true_onset_date)               AS "True Onset",
  COALESCE(
    -- Triage: the ticked symptoms, with "Other" (the last option) spelled out.
    REGEXP_REPLACE(o.triage_symptoms, '(^|, )Other$', '\1') || CASE WHEN o.triage_symptoms ~ '(^|, )Other$' THEN COALESCE(o.triage_symptoms_other, 'Other') ELSE '' END,
    NULLIF(CONCAT_WS(', ',
      CASE WHEN LOWER(o.fever) = 'yes'                THEN 'Fever' END,
      CASE WHEN LOWER(o.headache) = 'yes'             THEN 'Headache' END,
      CASE WHEN LOWER(o.chills) = 'yes'               THEN 'Chills' END,
      CASE WHEN LOWER(o.weakness) = 'yes'             THEN 'Weakness' END,
      CASE WHEN LOWER(o.joint_pain) = 'yes'           THEN 'Joint pain' END,
      CASE WHEN LOWER(o.fatigue) = 'yes'              THEN 'Fatigue' END,
      CASE WHEN LOWER(o.muscle_pain) = 'yes'          THEN 'Muscle pain' END,
      CASE WHEN LOWER(o.diarrhoea) = 'yes'            THEN 'Diarrhoea' END,
      CASE WHEN LOWER(o.nose_bleeding) = 'yes'        THEN 'Nose bleeding' END,
      CASE WHEN LOWER(o.vomiting) = 'yes'             THEN 'Vomiting' END,
      CASE WHEN LOWER(o.unexplained_bleeding) = 'yes' THEN 'Unexplained bleeding' END), ''),
    o.legacy_symptoms)                                 AS "Symptoms",
  COALESCE(CARDINALITY(STRING_TO_ARRAY(o.triage_symptoms, ', ')),
  (CASE WHEN LOWER(o.fever) = 'yes' THEN 1 ELSE 0 END + CASE WHEN LOWER(o.headache) = 'yes' THEN 1 ELSE 0 END
   + CASE WHEN LOWER(o.chills) = 'yes' THEN 1 ELSE 0 END + CASE WHEN LOWER(o.weakness) = 'yes' THEN 1 ELSE 0 END
   + CASE WHEN LOWER(o.joint_pain) = 'yes' THEN 1 ELSE 0 END + CASE WHEN LOWER(o.fatigue) = 'yes' THEN 1 ELSE 0 END
   + CASE WHEN LOWER(o.muscle_pain) = 'yes' THEN 1 ELSE 0 END + CASE WHEN LOWER(o.diarrhoea) = 'yes' THEN 1 ELSE 0 END
   + CASE WHEN LOWER(o.nose_bleeding) = 'yes' THEN 1 ELSE 0 END + CASE WHEN LOWER(o.vomiting) = 'yes' THEN 1 ELSE 0 END
   + CASE WHEN LOWER(o.unexplained_bleeding) = 'yes' THEN 1 ELSE 0 END)) AS "Symptom Count",
  o.known_contact                                      AS "Known Contact",
  o.known_case                                         AS "Known Case",
  o.travelled                                          AS "Travelled",
  o.travel_from                                        AS "Travel From",
  COALESCE(NULLIF(o.travel_mode_other, ''), o.travel_mode) AS "Travel Mode",
  o.sample_taken                                       AS "Sample Taken",
  o.meets_definition                                   AS "Meets Definition",
  nphiis.to_date_safe(o.specimen_date)                 AS "Specimen Date",
  COALESCE(NULLIF(o.specimen_type_other, ''), o.specimen_type) AS "Specimen Type",
  o.investigator                                       AS "Investigator",
  nphiis.to_date_safe(o.investigation_date)            AS "Investigated",
  -- Days from the alert to the field investigation.
  nphiis.to_date_safe(o.investigation_date) - nphiis.to_date_safe(o.alert_date) AS "Visit Lag",
  nphiis.to_date_safe(o.first_noticed)                 AS "First Noticed",
  nphiis.to_int_safe(o.suspected_cases)                AS "Suspected Cases",
  nphiis.to_int_safe(o.deaths)                         AS "Deaths",
  o.confirmed                                          AS "Confirmed",
  CASE WHEN {{ can_view_pii() | tojson }} THEN o.confirmed_source END AS "Confirming Source",
  o.concerns                                           AS "Concerns",
  nphiis.to_int_safe(o.likelihood)                     AS "Likelihood",
  nphiis.to_int_safe(o.impact)                         AS "Impact",
  o.risk_level                                         AS "Risk Level",
  o.actions                                            AS "Actions",
  -- Free text can name people.
  CASE WHEN {{ can_view_pii() | tojson }} THEN o.remarks END AS "Remarks",
  o.officer                                            AS "Officer",
  CASE WHEN {{ can_view_pii() | tojson }} THEN o.comments END AS "Comments",
  o.site_county                                        AS "Logged County",
  o.site_subcounty                                     AS "Logged Subcounty",
  -- Area columns for row-level security (the person's county / sub-county of residence), upper-case
  -- and single-spaced like the VHF datasets, so county and sub-county officers see their own alerts.
  TRIM(REGEXP_REPLACE(UPPER(COALESCE(o.res_county, '')), '\s+', ' ', 'g'))    AS county_rls,
  TRIM(REGEXP_REPLACE(UPPER(COALESCE(o.res_subcounty, '')), '\s+', ' ', 'g')) AS subcounty_rls
FROM alerts a
LEFT JOIN o ON o.o_patient_id = a.patient_id
