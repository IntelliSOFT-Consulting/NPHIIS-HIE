"""The FVD alerts dataset and dashboard.

    sudo docker exec superset_app python /app/docker/nphiis-analytics/fvd_alerts_setup.py [--force]

Run alert_log_setup.py first (it creates "Alert Answers"). Creates or updates the dataset "FVD
Alerts" (postgres/fvd_alert_line_list.sql: one row per FVD Alert Notification Form), the charts
named "FVD Alerts - ...", the dashboard "FVD Alerts", and its embedding for the admin portal
(fixed id; nphiis-admin FvdAlertsView.tsx and ReportsSection.tsx). Safe to re-run; also works
before the first alert has reached the warehouse. Tabs are built once unless --force.

Row-level security: every Superset rule that covers "vhf_contacts (Postgres)" also covers this
dataset, and embedded dashboards filter it on county_rls / subcounty_rls (where the alert is).
"""
import json
import sys

from alert_datasets import embed_dashboard, ensure_dataset
from alert_log_dashboard_setup import ALERTS, big_number, counts_table, line_list, pie, where
from guest_qc import apply_guest_query_context
from tabbed_layout import apply_layout

DATABASE_NAME = "NPHIIS Analytics (Postgres)"
DATASET_NAME = "FVD Alerts"
ANSWERS_DATASET = "Alert Answers"
DASHBOARD = "FVD Alerts"
SLUG = "fvd-alerts"
RLS_LIKE = "vhf_contacts (Postgres)"
# uuid5(NAMESPACE_URL, "nphiis:superset:dashboard:FVD Alerts")
EMBED_UUID = "413ad521-2c14-5c3c-a959-33f8df0fab4e"
DATE_COLUMNS = ("Date Alerted", "Epi Week", "Onset Date", "Death Date", "Verified")
NUMBER_COLUMNS = ("Age", "Verify Lag")

METRICS = [
    ("count_alerts", "Alerts", "COUNT(*)"),
    ("validated", "Validated", "COUNT(*) FILTER (WHERE \"Conclusion\" = 'Validated')"),
    ("in_progress", "In progress", "COUNT(*) FILTER (WHERE \"Conclusion\" = 'In progress')"),
    ("avg_days_to_verify", "Average days to verification", 'AVG("Verify Lag")'),
]

# Names, phones, village and free text are PII (ADMINISTRATOR-only in the SQL): not in the table.
LIST_COLUMNS = [
    "Date Alerted", "EPID", "Conclusion", "Nature", "Source", "County", "Sub County", "Ward", "Facility",
    "Sex", "Age", "Onset Date", "Symptoms", "Epi Link", "Health Status", "Secure Area", "Resistance",
    "Verified", "Verify Lag",
]


def answers(question):
    return {
        **counts_table(["Answer"], "Alerts"),
        "adhoc_filters": [where("Form", "FVD Alert"), where("Question", question)],
    }


def conclusion_count(value, subheader):
    return big_number(f"COUNT(*) FILTER (WHERE \"Conclusion\" = '{value}')", value, subheader)


LIST = line_list(LIST_COLUMNS)
LIST["column_config"] = {"EPID": {"columnWidth": 190, "horizontalAlign": "left"}}

# (name, params)
CHARTS = [
    ("FVD Alerts - alerts", big_number("COUNT(*)", "Alerts", "Alerts notified")),
    ("FVD Alerts - in progress", conclusion_count("In progress", "Verification in progress")),
    ("FVD Alerts - validated", conclusion_count("Validated", "Validated")),
    ("FVD Alerts - discarded", conclusion_count("Discarded", "Discarded")),
    (
        "FVD Alerts - alerts per week",
        {
            "viz_type": "echarts_timeseries_bar", "x_axis": "Epi Week", "time_grain_sqla": "P1W",
            "metrics": [ALERTS], "groupby": ["Conclusion"], "adhoc_filters": [], "row_limit": 10000,
            "orientation": "vertical", "stack": "Stack", "color_scheme": "supersetColors", "show_legend": True,
            "legendType": "plain", "y_axis_format": ",d", "x_axis_time_format": "%d %b %Y",
        },
    ),
    ("FVD Alerts - by nature", pie(["Nature"])),
    ("FVD Alerts - by county", counts_table(["County"], "Alerts")),
    ("FVD Alerts - by source", pie(["Source"])),
    ("FVD Alerts - by symptom", answers("Symptoms")),
    ("FVD Alerts - by health status", answers("Health Status")),
    ("FVD Alerts - epidemiological link", pie(["Epi Link"], adhoc_filters=[where("Nature", "Case")])),
    ("FVD Alerts - secure area", pie(["Secure Area"])),
    ("FVD Alerts - resistance", pie(["Resistance"])),
    ("FVD Alerts - line list", LIST),
]
# Tab -> rows -> (chart name, width, height).
TABS = [
    ("overview", "Overview", [
        [("FVD Alerts - alerts", 3, 22), ("FVD Alerts - in progress", 3, 22), ("FVD Alerts - validated", 3, 22), ("FVD Alerts - discarded", 3, 22)],
        [("FVD Alerts - alerts per week", 8, 50), ("FVD Alerts - by nature", 4, 50)],
        [("FVD Alerts - by county", 6, 50), ("FVD Alerts - by source", 6, 50)],
    ]),
    ("details", "What was reported", [
        [("FVD Alerts - by symptom", 6, 50), ("FVD Alerts - by health status", 6, 50)],
        [("FVD Alerts - epidemiological link", 4, 50), ("FVD Alerts - secure area", 4, 50), ("FVD Alerts - resistance", 4, 50)],
    ]),
    ("list", "Line list", [[("FVD Alerts - line list", 12, 100)]]),
]


def main(force):
    from superset.app import create_app

    with create_app().app_context():
        from superset.connectors.sqla.models import SqlaTable
        from superset.extensions import db
        from superset.models.core import Database
        from superset.models.dashboard import Dashboard
        from superset.models.slice import Slice

        pg = db.session.query(Database).filter_by(database_name=DATABASE_NAME).one_or_none()
        answers_ds = db.session.query(SqlaTable).filter_by(table_name=ANSWERS_DATASET).one_or_none()
        if pg is None or answers_ds is None:
            print("SKIP: run vhf_postgres_setup.py and alert_log_setup.py first")
            return
        ds = ensure_dataset(
            db, pg, DATASET_NAME, "fvd_alert_line_list.sql", "One row per FVD alert notification",
            DATE_COLUMNS, RLS_LIKE, METRICS, NUMBER_COLUMNS,
        )
        owners = list(ds.owners)

        slices = []
        for name, params in CHARTS:
            on = answers_ds if any(f["subject"] == "Question" for f in params["adhoc_filters"]) else ds
            s = db.session.query(Slice).filter_by(slice_name=name).one_or_none()
            if s is None:
                s = Slice(slice_name=name)
                s.owners = owners
                db.session.add(s)
            s.viz_type = params["viz_type"]
            s.datasource_type = "table"
            s.datasource_id = on.id
            s.params = json.dumps({**params, "datasource": f"{on.id}__table"})
            slices.append(s)
        db.session.flush()  # new slices need ids before their query_context
        for s in slices:
            # Embedded guests need a stored query_context ("cannot modify chart payload").
            apply_guest_query_context(s, json.loads(s.params))
        db.session.commit()

        dash = db.session.query(Dashboard).filter_by(dashboard_title=DASHBOARD).one_or_none()
        if dash is None:
            dash = Dashboard(dashboard_title=DASHBOARD, slug=SLUG)
            dash.owners = owners
            db.session.add(dash)
        dash.slices = slices
        if not dash.json_metadata:
            dash.json_metadata = json.dumps({
                "color_scheme": "supersetColors", "refresh_frequency": 0, "cross_filters_enabled": True,
            })
        apply_layout(dash, "fvd", TABS, force)
        dash.published = True
        db.session.commit()
        print("dashboard", dash.id, dash.dashboard_title, "charts", len(dash.slices))
        embed_dashboard(db, dash, EMBED_UUID)


if __name__ == "__main__":
    main("--force" in sys.argv[1:])
