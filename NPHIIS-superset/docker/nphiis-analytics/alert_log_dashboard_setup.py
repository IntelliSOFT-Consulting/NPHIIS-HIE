"""The Alert Log dashboard, built on the "Alert Log Line List" and "Alert Answers" datasets.

    sudo docker exec superset_app python /app/docker/nphiis-analytics/alert_log_dashboard_setup.py

Run alert_log_setup.py first (it creates the datasets). Creates or updates the charts named
"Alert Log - ..." and the dashboard "Alert Log", and embeds it in the admin portal (fixed embed id,
nphiis-admin src/components/dashboard/ReportsSection.tsx). Safe to re-run; it touches nothing else.

Tabs (built once, see tabbed_layout.apply_layout):
    Overview           Alert Triage form: alerts, suspected cases, deaths, risk, weekly trend, place
    Triage             symptoms, concerns, recommended actions, mode, confirmation
    Line list          every alert
    Earlier alert log  charts of the form used before the triage form (patient, specimen)

The line list is also placed at the bottom of the "VHF / Ebola Surveillance" dashboard. Row-level
security comes from the dataset (alert_log_setup.py): county and sub-county officers see only
alerts from their own area.
"""
import json
import sys

from alert_datasets import embed_dashboard
from guest_qc import apply_guest_query_context
from tabbed_layout import apply_layout

DATASET_NAME = "Alert Log Line List"
ANSWERS_DATASET = "Alert Answers"
DASHBOARD = "Alert Log"
SLUG = "alert-log"
VHF_DASHBOARD = "VHF / Ebola Surveillance"
LINE_LIST_CHART = "Alert Log - line list"
# uuid5(NAMESPACE_URL, "nphiis:superset:dashboard:Alert Log")
EMBED_UUID = "c4e0f945-2e86-5bda-8634-f524a9654842"


def metric(sql, label):
    return {"expressionType": "SQL", "sqlExpression": sql, "label": label, "hasCustomLabel": True}


ALERTS = metric("COUNT(*)", "Alerts")


def big_number(sql, label, subheader):
    return {
        "viz_type": "big_number_total",
        "adhoc_filters": [],
        "metric": metric(sql, label),
        "subheader": subheader,
        "y_axis_format": ",d",
        "header_font_size": 0.4,
        "subheader_font_size": 0.15,
    }


def counts_table(groupby, order_label):
    return {
        "viz_type": "table",
        "query_mode": "aggregate",
        "adhoc_filters": [],
        "groupby": groupby,
        "metrics": [ALERTS],
        "timeseries_limit_metric": ALERTS,
        "order_desc": True,
        "row_limit": 200,
        "show_cell_bars": True,
    }


def where(column, value):
    return {"expressionType": "SIMPLE", "clause": "WHERE", "subject": column, "operator": "==", "comparator": value}


def answers(question):
    """Alerts per ticked option of one question (on the Alert Answers dataset)."""
    return {
        **counts_table(["Answer"], "Alerts"),
        "adhoc_filters": [where("Form", "Alert Log"), where("Question", question)],
    }


def pie(groupby, **extra):
    return {
        "viz_type": "pie", "adhoc_filters": [], "groupby": groupby, "metric": ALERTS, "row_limit": 20,
        "color_scheme": "supersetColors", "show_legend": True, "legendType": "plain", "label_type": "value",
        "donut": True, "show_labels": True, "sort_by_metric": True, **extra,
    }


TRIAGE = where("Form", "Alert Triage")
EARLIER = where("Form", "Earlier Alert Log")

# Patient Name / Phone / Village are PII (ADMINISTRATOR-only in the dataset SQL); omit from the
# default table so non-admin embeds do not show empty identifier columns.
LIST_COLUMNS = [
    "Date Alerted", "Alert ID", "Risk Level", "Source", "Mode", "Reported By", "County", "Sub County",
    "Symptoms", "First Noticed", "Suspected Cases", "Deaths", "Confirmed", "Concerns", "Actions", "Form",
]
EARLIER_COLUMNS = [
    "Date Alerted", "Alert ID", "Source", "Reported By", "Sex", "Age", "County",
    "Sub County", "Symptoms", "Travelled", "Meets Definition", "Sample Taken", "Vital Status",
    "Investigated", "Visit Lag",
]

def line_list(columns, filters=()):
    return {
        "viz_type": "table",
        "query_mode": "raw",
        "table_timestamp_format": "%d/%m/%Y",
        "adhoc_filters": list(filters),
        "all_columns": columns,
        "order_by_cols": [json.dumps(["Date Alerted", False])],
        "row_limit": 1000,
        # Keep the id on one line instead of one EPID segment per line.
        "column_config": {"Alert ID": {"columnWidth": 190, "horizontalAlign": "left"}},
        "include_search": True,
        "page_length": 25,
    }


# (name, params)
CHARTS = [
    ("Alert Log - alerts", big_number("COUNT(*)", "Alerts", "Alerts logged")),
    ("Alert Log - suspected cases", big_number('COALESCE(SUM("Suspected Cases"), 0)', "Suspected cases", "Suspected cases reported")),
    ("Alert Log - deaths", big_number('COALESCE(SUM("Deaths"), 0)', "Deaths", "Deaths reported")),
    ("Alert Log - high risk", big_number("COUNT(*) FILTER (WHERE \"Risk Level\" IN ('High', 'Critical'))", "High risk", "High or critical risk")),
    (
        "Alert Log - alerts per week",
        {
            "viz_type": "echarts_timeseries_bar",
            "x_axis": "Epi Week",
            "time_grain_sqla": "P1W",
            "metrics": [ALERTS],
            "groupby": [],
            "adhoc_filters": [],
            "row_limit": 10000,
            "orientation": "vertical",
            "color_scheme": "supersetColors",
            "show_legend": False,
            "y_axis_format": ",d",
            "x_axis_time_format": "%d %b %Y",
        },
    ),
    ("Alert Log - by source", pie(["Source"])),
    ("Alert Log - by risk level", pie(["Risk Level"], adhoc_filters=[TRIAGE])),
    ("Alert Log - by county", counts_table(["County"], "Alerts")),
    ("Alert Log - by symptom", answers("Symptoms")),
    ("Alert Log - by concern", answers("Concerns")),
    ("Alert Log - by recommended action", answers("Actions")),
    ("Alert Log - by mode of reporting", pie(["Mode"], adhoc_filters=[TRIAGE])),
    ("Alert Log - confirmed by another source", pie(["Confirmed"], adhoc_filters=[TRIAGE])),
    ("Alert Log - by symptom count", counts_table(["Symptom Count"], "Alerts")),
    (LINE_LIST_CHART, line_list(LIST_COLUMNS)),
    ("Alert Log - meet definition", big_number("COUNT(*) FILTER (WHERE LOWER(\"Meets Definition\") = 'yes')", "Meet definition", "Meet the suspected case definition")),
    ("Alert Log - samples taken", big_number("COUNT(*) FILTER (WHERE LOWER(\"Sample Taken\") = 'yes')", "Samples", "Samples collected")),
    ("Alert Log - deceased", big_number("COUNT(*) FILTER (WHERE LOWER(\"Vital Status\") = 'deceased')", "Deceased", "Deceased at the time of alert")),
    ("Alert Log - earlier line list", line_list(EARLIER_COLUMNS, [EARLIER])),
]
# Tab -> rows -> (chart name, width, height).
TABS = [
    ("overview", "Overview", [
        [("Alert Log - alerts", 3, 22), ("Alert Log - suspected cases", 3, 22), ("Alert Log - deaths", 3, 22), ("Alert Log - high risk", 3, 22)],
        [("Alert Log - alerts per week", 8, 50), ("Alert Log - by risk level", 4, 50)],
        [("Alert Log - by county", 6, 50), ("Alert Log - by source", 6, 50)],
    ]),
    ("triage", "Triage", [
        [("Alert Log - by symptom", 4, 50), ("Alert Log - by concern", 4, 50), ("Alert Log - by recommended action", 4, 50)],
        [("Alert Log - by mode of reporting", 4, 50), ("Alert Log - confirmed by another source", 4, 50), ("Alert Log - by symptom count", 4, 50)],
    ]),
    ("list", "Line list", [[(LINE_LIST_CHART, 12, 100)]]),
    ("earlier", "Earlier alert log", [
        [("Alert Log - meet definition", 4, 22), ("Alert Log - samples taken", 4, 22), ("Alert Log - deceased", 4, 22)],
        [("Alert Log - earlier line list", 12, 90)],
    ]),
]


def main(force=False):
    from superset.app import create_app

    with create_app().app_context():
        from superset.connectors.sqla.models import SqlaTable
        from superset.extensions import db
        from superset.models.dashboard import Dashboard
        from superset.models.slice import Slice

        ds = db.session.query(SqlaTable).filter_by(table_name=DATASET_NAME).one_or_none()
        if ds is None:
            print(f"SKIP: no dataset {DATASET_NAME!r}; run alert_log_setup.py first")
            return
        answers_ds = db.session.query(SqlaTable).filter_by(table_name=ANSWERS_DATASET).one_or_none()
        if answers_ds is None:
            print(f"SKIP: no dataset {ANSWERS_DATASET!r}; run alert_log_setup.py first")
            return
        owners = list(ds.owners)

        slices = []
        for name, params in CHARTS:
            on = answers_ds if any(f["subject"] == "Question" for f in params["adhoc_filters"]) else ds
            params = {**params, "datasource": f"{on.id}__table"}
            s = db.session.query(Slice).filter_by(slice_name=name).one_or_none()
            if s is None:
                s = Slice(slice_name=name)
                s.owners = owners
                db.session.add(s)
            s.viz_type = params["viz_type"]
            s.datasource_type = "table"
            s.datasource_id = on.id
            s.params = json.dumps(params)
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
                "color_scheme": "supersetColors",
                "refresh_frequency": 0,
                "cross_filters_enabled": True,
            })
        apply_layout(dash, "alog", TABS, force)
        dash.published = True
        db.session.commit()
        embed_dashboard(db, dash, EMBED_UUID)
        print("dashboard", dash.id, dash.dashboard_title, "charts", len(dash.slices))

        add_to_vhf_dashboard(db, Dashboard, next(s for s in slices if s.slice_name == LINE_LIST_CHART))


def add_to_vhf_dashboard(db, Dashboard, chart):
    """Appends the line list as the last row of the VHF / Ebola Surveillance dashboard (once)."""
    vhf = db.session.query(Dashboard).filter_by(dashboard_title=VHF_DASHBOARD).one_or_none()
    if vhf is None:
        print(f"SKIP: no dashboard {VHF_DASHBOARD!r}")
        return
    position = json.loads(vhf.position_json or "{}")
    if any(v.get("meta", {}).get("chartId") == chart.id for v in position.values() if isinstance(v, dict)):
        print("line list already on", VHF_DASHBOARD)
        return
    row_id, chart_id = "ROW-alertlog-vhf", "CHART-alertlog-vhf"
    position[row_id] = {
        "children": [chart_id], "id": row_id, "type": "ROW",
        "meta": {"background": "BACKGROUND_TRANSPARENT"}, "parents": ["ROOT_ID", "GRID_ID"],
    }
    position[chart_id] = {
        "children": [], "id": chart_id, "type": "CHART",
        "meta": {"chartId": chart.id, "sliceName": chart.slice_name, "width": 12, "height": 90, "uuid": str(chart.uuid)},
        "parents": ["ROOT_ID", "GRID_ID", row_id],
    }
    position["GRID_ID"]["children"] = [c for c in position["GRID_ID"]["children"] if c != row_id] + [row_id]
    vhf.position_json = json.dumps(position)
    if chart not in vhf.slices:
        vhf.slices = list(vhf.slices) + [chart]
    db.session.commit()
    print("line list added to the bottom of", VHF_DASHBOARD, "charts", len(vhf.slices))


if __name__ == "__main__":
    main("--force" in sys.argv[1:])
