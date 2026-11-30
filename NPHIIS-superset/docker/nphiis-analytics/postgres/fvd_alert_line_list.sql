-- FVD alerts on Postgres: one row per alert (FVD Alert Notification Form,
-- fvd-alert-notification.json, filled on mobile or in the portal's Outbreak Response > Alert Management).
--
-- Same storage as the Alert Log (alert_log_line_list.sql): a Patient with identifier system
-- 'fvd-alert-notification' and one Observation per answer, coded by linkId; the latest wins.
-- County / Sub County are where the alert IS (section D), not where it was received.
-- Column names avoid plain three-word names and SQL keywords: Superset rejects those in
-- table charts as sub-queries.
WITH alerts AS (
  SELECT p.id AS patient_id,
         MAX(CASE WHEN i.type_code = 'EPID' THEN NULLIF(i.value, '') END) AS epid
  FROM public.patient_flat_pg p
  JOIN public.patient_identifier_pg i ON i.id = p.id
  WHERE p.active IS DISTINCT FROM false
  GROUP BY p.id
  HAVING MAX(CASE WHEN i.system = 'fvd-alert-notification' THEN 1 ELSE 0 END) = 1
),
obs_latest AS (
  SELECT patient_id, code, val FROM (
    SELECT o.patient_id, NULLIF(o.code, '') AS code,
           COALESCE(NULLIF(o.value_string, ''), NULLIF(o.value_cc_text, ''),
                    NULLIF(o.value_cc_display, ''), SUBSTRING(NULLIF(o.value_datetime, '') FROM 1 FOR 10),
                    NULLIF(o.value_integer, ''), NULLIF(o.value_boolean, ''),
                    NULLIF(o.value_quantity, '')) AS val,
           ROW_NUMBER() OVER (PARTITION BY o.patient_id, o.code
                              ORDER BY NULLIF(o.last_updated, '')::timestamptz DESC NULLS LAST,
                                       NULLIF(o.issued, '')::timestamptz DESC NULLS LAST, o.id COLLATE "C") rn
    FROM public.observation_flat_pg o
    WHERE o.patient_id IN (SELECT patient_id FROM alerts)
  ) x WHERE rn = 1 AND code IS NOT NULL
),
o AS (
  SELECT patient_id AS o_patient_id,
    MAX(CASE WHEN code = 'fvd-reference'          THEN val END) AS reference,
    MAX(CASE WHEN code = 'fvd-notification-date'  THEN val END) AS notified,
    MAX(CASE WHEN code = 'fvd-time'               THEN val END) AS time_received,
    MAX(CASE WHEN code = 'fvd-received-by'        THEN val END) AS received_by,
    MAX(CASE WHEN code = 'fvd-source'             THEN val END) AS source,
    MAX(CASE WHEN code = 'fvd-source-other'       THEN val END) AS source_other,
    MAX(CASE WHEN code = 'fvd-anonymous'          THEN val END) AS anonymous,
    MAX(CASE WHEN code = 'fvd-reporter-name'      THEN val END) AS reporter,
    MAX(CASE WHEN code = 'fvd-reporter-phone'     THEN val END) AS reporter_phone,
    MAX(CASE WHEN code = 'fvd-reporter-role'      THEN val END) AS reporter_role,
    MAX(CASE WHEN code = 'a4-county'              THEN val END) AS county,
    MAX(CASE WHEN code = 'a3-sub-county'          THEN val END) AS subcounty,
    MAX(CASE WHEN code = 'a2-ward'                THEN val END) AS ward,
    MAX(CASE WHEN code = 'fvd-village'            THEN val END) AS village,
    MAX(CASE WHEN code = 'fvd-facility'           THEN val END) AS facility,
    MAX(CASE WHEN code = 'fvd-alert-nature'       THEN val END) AS nature,
    MAX(CASE WHEN code = 'fvd-case-name'          THEN val END) AS case_name,
    MAX(CASE WHEN code = '492731638700'           THEN val END) AS age_years,
    MAX(CASE WHEN code = '929966324957'           THEN val END) AS sex,
    MAX(CASE WHEN code = 'fvd-onset-date'         THEN val END) AS onset_date,
    MAX(CASE WHEN code = 'fvd-symptoms'           THEN val END) AS symptoms,
    MAX(CASE WHEN code = 'fvd-symptoms-other'     THEN val END) AS symptoms_other,
    MAX(CASE WHEN code = 'fvd-epi-link'           THEN val END) AS epi_link,
    MAX(CASE WHEN code = 'fvd-health-status'      THEN val END) AS health_status,
    MAX(CASE WHEN code = 'fvd-death-date'         THEN val END) AS death_date,
    MAX(CASE WHEN code = 'fvd-event-description'  THEN val END) AS event_description,
    MAX(CASE WHEN code = 'fvd-household-head'     THEN val END) AS household_head,
    MAX(CASE WHEN code = 'fvd-area-chief'         THEN val END) AS area_chief,
    MAX(CASE WHEN code = 'fvd-secure-area'        THEN val END) AS secure_area,
    MAX(CASE WHEN code = 'fvd-resistance'         THEN val END) AS resistance,
    MAX(CASE WHEN code = 'fvd-verification-date'  THEN val END) AS verified,
    MAX(CASE WHEN code = 'fvd-verifier'           THEN val END) AS verifier,
    MAX(CASE WHEN code = 'fvd-conclusion'         THEN val END) AS conclusion,
    MAX(CASE WHEN code = 'fvd-officer-name'       THEN val END) AS officer,
    MAX(CASE WHEN code IN ('294367770999','294367770999_county','294367770999_sub_county','294367770999_national') THEN val END) AS site_county,
    MAX(CASE WHEN code IN ('819946803642','819946803642_county','819946803642_sub_county','819946803642_national') THEN val END) AS site_subcounty,
    MAX(CASE WHEN code IN ('819946803677','819946803677_county','819946803677_sub_county','819946803677_national') THEN val END) AS site_facility
  FROM obs_latest
  GROUP BY patient_id
)
SELECT
  {% if cache_key_wrapper is defined %}{% set _ = cache_key_wrapper('pii:' ~ (can_view_pii()|string)) %}{% endif %}
  CASE WHEN {{ can_view_pii() | tojson }} THEN a.patient_id END AS "Patient ID",
  a.epid                                               AS "EPID",
  o.reference                                          AS "Reference",
  nphiis.to_date_safe(o.notified)                      AS "Date Alerted",
  DATE_TRUNC('week', nphiis.to_date_safe(o.notified))::date AS "Epi Week",
  SUBSTRING(o.time_received FROM 1 FOR 5)              AS "Time Received",
  o.received_by                                        AS "Received By",
  COALESCE(NULLIF(o.source_other, ''), o.source)       AS "Source",
  o.anonymous                                          AS "Anonymous",
  CASE WHEN {{ can_view_pii() | tojson }} THEN o.reporter END AS "Reporter",
  CASE WHEN {{ can_view_pii() | tojson }} THEN o.reporter_phone END AS "Reporter Phone",
  o.reporter_role                                      AS "Reporter Role",
  o.county                                             AS "County",
  o.subcounty                                          AS "Sub County",
  o.ward                                               AS "Ward",
  CASE WHEN {{ can_view_pii() | tojson }} THEN o.village END AS "Village",
  o.facility                                           AS "Facility",
  o.nature                                             AS "Nature",
  CASE WHEN {{ can_view_pii() | tojson }} THEN o.case_name END AS "Case Name",
  nphiis.to_int_safe(o.age_years)                      AS "Age",
  o.sex                                                AS "Sex",
  nphiis.to_date_safe(o.onset_date)                    AS "Onset Date",
  REPLACE(o.symptoms, 'Other (specify)', COALESCE(o.symptoms_other, 'Other')) AS "Symptoms",
  o.epi_link                                           AS "Epi Link",
  o.health_status                                      AS "Health Status",
  nphiis.to_date_safe(o.death_date)                    AS "Death Date",
  CASE WHEN o.health_status ~* 'death' OR NULLIF(o.death_date, '') IS NOT NULL THEN 'Yes' ELSE 'No' END AS "Died",
  -- Free text can name people.
  CASE WHEN {{ can_view_pii() | tojson }} THEN o.event_description END AS "Event Description",
  CASE WHEN {{ can_view_pii() | tojson }} THEN o.household_head END AS "Household Head",
  CASE WHEN {{ can_view_pii() | tojson }} THEN o.area_chief END AS "Area Chief",
  o.secure_area                                        AS "Secure Area",
  o.resistance                                         AS "Resistance",
  nphiis.to_date_safe(o.verified)                      AS "Verified",
  o.verifier                                           AS "Verifier",
  -- Days from the notification to the verification.
  nphiis.to_date_safe(o.verified) - nphiis.to_date_safe(o.notified) AS "Verify Lag",
  o.conclusion                                         AS "Conclusion",
  o.officer                                            AS "Officer",
  o.site_county                                        AS "Logged County",
  o.site_subcounty                                     AS "Logged Subcounty",
  o.site_facility                                      AS "Logged Facility",
  -- Area columns for row-level security, like the Alert Log.
  TRIM(REGEXP_REPLACE(UPPER(COALESCE(o.county, '')), '\s+', ' ', 'g'))    AS county_rls,
  TRIM(REGEXP_REPLACE(UPPER(COALESCE(o.subcounty, '')), '\s+', ' ', 'g')) AS subcounty_rls
FROM alerts a
LEFT JOIN o ON o.o_patient_id = a.patient_id
