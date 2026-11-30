-- Alert answers on Postgres: one row per alert and ticked option, for the questions that take
-- several answers (stored as one text, "Fever, Rash"). Both alert forms: "Form" is 'Alert Log'
-- (alert-rumor-log.json) or 'FVD Alert' (fvd-alert-notification.json). No identifying columns.
WITH alerts AS (
  SELECT p.id AS patient_id,
         MAX(CASE i.system WHEN 'alert-rumor-log' THEN 'Alert Log' WHEN 'fvd-alert-notification' THEN 'FVD Alert' END) AS form
  FROM public.patient_flat_pg p
  JOIN public.patient_identifier_pg i ON i.id = p.id
  WHERE p.active IS DISTINCT FROM false
    AND i.system IN ('alert-rumor-log', 'fvd-alert-notification')
  GROUP BY p.id
),
obs_latest AS (
  SELECT patient_id, code, val FROM (
    SELECT o.patient_id, o.code,
           COALESCE(NULLIF(o.value_string, ''), NULLIF(o.value_cc_text, ''), NULLIF(o.value_cc_display, ''),
                    NULLIF(o.value_datetime, '')) AS val,
           ROW_NUMBER() OVER (PARTITION BY o.patient_id, o.code
                              ORDER BY NULLIF(o.last_updated, '')::timestamptz DESC NULLS LAST,
                                       NULLIF(o.issued, '')::timestamptz DESC NULLS LAST, o.id COLLATE "C") rn
    FROM public.observation_flat_pg o
    WHERE o.patient_id IN (SELECT patient_id FROM alerts)
      AND o.code IN ('alert-date', 'fvd-notification-date', 'a4-county', 'a3-sub-county', 'alert-symptoms',
                     'alert-concerns', 'alert-actions', 'fvd-symptoms', 'fvd-health-status')
  ) x WHERE rn = 1
),
place AS (
  SELECT patient_id AS p_id,
         MAX(CASE WHEN code IN ('alert-date', 'fvd-notification-date') THEN val END) AS alert_date,
         MAX(CASE WHEN code = 'a4-county' THEN val END) AS county,
         MAX(CASE WHEN code = 'a3-sub-county' THEN val END) AS subcounty
  FROM obs_latest
  GROUP BY patient_id
)
SELECT
  a.form                                               AS "Form",
  CASE o.code WHEN 'alert-concerns' THEN 'Concerns'
              WHEN 'alert-actions' THEN 'Actions'
              WHEN 'fvd-health-status' THEN 'Health Status'
              ELSE 'Symptoms' END                      AS "Question",
  REPLACE(t.answer, ' (specify)', '')                  AS "Answer",
  nphiis.to_date_safe(p.alert_date)                    AS "Date Alerted",
  p.county                                             AS "County",
  p.subcounty                                          AS "Sub County",
  TRIM(REGEXP_REPLACE(UPPER(COALESCE(p.county, '')), '\s+', ' ', 'g'))    AS county_rls,
  TRIM(REGEXP_REPLACE(UPPER(COALESCE(p.subcounty, '')), '\s+', ' ', 'g')) AS subcounty_rls
FROM alerts a
JOIN obs_latest o ON o.patient_id = a.patient_id
 AND o.code IN ('alert-symptoms', 'alert-concerns', 'alert-actions', 'fvd-symptoms', 'fvd-health-status')
LEFT JOIN place p ON p.p_id = a.patient_id
CROSS JOIN LATERAL UNNEST(STRING_TO_ARRAY(o.val, ', ')) AS t(answer)
