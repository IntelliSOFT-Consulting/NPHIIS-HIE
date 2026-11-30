"""Shared by the alert setup scripts: a Postgres dataset from postgres/*.sql, and embedding a
dashboard in the admin portal under a fixed id."""
import os
import sys
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "postgres"))
from render import render  # noqa: E402


def _columns_of_empty(pg, sql):
    """Column names of a query that returns no rows (Superset itself finds none)."""
    from sqlalchemy import text

    with pg.get_sqla_engine(schema="public") as engine, engine.connect() as conn:
        result = conn.execute(text(f"SELECT * FROM ({sql}) AS q LIMIT 0"))
        return list(result.keys())


def ensure_dataset(db, pg, name, sql_file, description, date_columns, rls_like, metrics=(), number_columns=()):
    """Create or update a dataset; also works before any record has reached the warehouse."""
    from superset.connectors.sqla.models import RowLevelSecurityFilter, SqlaTable, SqlMetric, TableColumn

    ds = db.session.query(SqlaTable).filter_by(table_name=name, database_id=pg.id).one_or_none()
    if ds is None:
        ds = SqlaTable(table_name=name, database_id=pg.id, schema="public")
        db.session.add(ds)
    ds.sql = render(sql_file)
    ds.description = f"{description}, from NPHIIS-superset/docker/nphiis-analytics/postgres/{sql_file}."
    ds.main_dttm_col = date_columns[0]
    db.session.commit()
    ds.fetch_metadata()
    known = {c.column_name for c in ds.columns}
    if not known:
        for column in _columns_of_empty(pg, ds.get_rendered_sql(ds.get_template_processor())):
            kind = "DATE" if column in date_columns else "INTEGER" if column in number_columns else "TEXT"
            ds.columns.append(TableColumn(column_name=column, type=kind, is_active=True))
    for col in ds.columns:
        col.filterable = True
        col.groupby = True
        col.is_dttm = col.column_name in date_columns
        if col.is_dttm:
            col.python_date_format = "%Y-%m-%d"  # dates only, no 00:00:00 time part
    for metric_name, verbose, expression in metrics:
        m = next((m for m in ds.metrics if m.metric_name == metric_name), None)
        if m is None:
            m = SqlMetric(metric_name=metric_name)
            ds.metrics.append(m)
        m.verbose_name, m.expression = verbose, expression
    # The same row-level security as the VHF datasets (county_rls / subcounty_rls columns).
    like = db.session.query(SqlaTable).filter_by(table_name=rls_like, database_id=pg.id).one_or_none()
    if like is not None:
        for rule in db.session.query(RowLevelSecurityFilter).all():
            if like in rule.tables and ds not in rule.tables:
                rule.tables.append(ds)
    db.session.commit()
    print("dataset", ds.id, ds.table_name, "columns", len(ds.columns))
    return ds


def embed_dashboard(db, dash, embed_uuid):
    """Embed for the admin portal: same allowed origins as the other embedded dashboards."""
    from superset.models.embedded_dashboard import EmbeddedDashboard

    env = os.environ.get("EMBED_DOMAINS") or os.environ.get("EMBEDDED_ALLOWED_ORIGINS", "")
    domains = {d.strip() for d in env.split(",") if d.strip()}
    for e in db.session.query(EmbeddedDashboard).all():
        domains.update(e.allowed_domains or [])
    domains = {d for d in domains if "://" in d}  # same_origin needs scheme + host
    e = db.session.query(EmbeddedDashboard).filter_by(dashboard_id=dash.id).one_or_none()
    if e is None:
        e = EmbeddedDashboard(dashboard_id=dash.id)
        db.session.add(e)
    if str(e.uuid) != embed_uuid:
        e.uuid = uuid.UUID(embed_uuid)
    e.allow_domain_list = ",".join(sorted(domains))
    db.session.commit()
    print("embed", dash.dashboard_title, e.uuid, "domains", len(e.allowed_domains))
