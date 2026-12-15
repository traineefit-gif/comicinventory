import pg from 'pg'
import { databaseConfig } from '../src/database-config.js'

const db = new pg.Client(databaseConfig())
try {
  await db.connect()
  await db.query('BEGIN READ ONLY')
  await db.query('SET LOCAL statement_timeout = 8000')
  await db.query('SET LOCAL search_path = "DB_comic_inventory"')
  const checks = {
    access: `SELECT current_setting('server_version_num') AS version, current_setting('transaction_read_only') AS read_only,
      has_schema_privilege('DB_comic_inventory','CREATE') AS can_create,
      rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolreplication
      FROM pg_roles WHERE rolname = current_user`,
    migrations: `SELECT
      EXISTS (SELECT FROM information_schema.columns WHERE table_schema='DB_comic_inventory'
        AND table_name='TD_stock_movements' AND column_name='issue_channel') AS issue_channel,
      (SELECT count(*) FROM information_schema.columns WHERE table_schema='DB_comic_inventory'
        AND table_name='MD_cards' AND column_name IN ('name_th','name_en','name_jp','set_name','card_number',
          'rarity','language','created_at','photo_jpeg')) AS card_fields_of_9,
      to_regclass('"DB_comic_inventory"."TD_card_price_assessments"') IS NOT NULL AS assessments,
      (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='staff_private' AND c.relkind='r' AND c.relrowsecurity) AS staff_tables_with_rls`,
    staff: `SELECT
      has_schema_privilege(n.oid,'USAGE') AS schema_usage,
      has_column_privilege(c.oid,'Email','SELECT') AS login_email_read,
      has_table_privilege(c.oid,'SELECT') AS full_staff_read,
      has_any_column_privilege(c.oid,'UPDATE') AS staff_update,
      has_any_column_privilege(c.oid,'INSERT') OR has_table_privilege(c.oid,'DELETE') AS staff_manage,
      has_any_column_privilege(p.oid,'SELECT') AS personal_info_read
      FROM pg_namespace n JOIN pg_class c ON c.relnamespace=n.oid AND c.relname='MD_Staff'
      LEFT JOIN pg_class p ON p.relnamespace=n.oid AND p.relname='MD_PersonInfo'
      WHERE n.nspname='staff_private'`,
    objects: `SELECT count(*) FILTER (WHERE relkind='r') AS tables, count(*) FILTER (WHERE relkind='v') AS views,
      count(*) FILTER (WHERE relkind='i') AS indexes, count(*) FILTER (WHERE relowner=current_user::regrole AND relkind='r') AS owned
      FROM pg_class WHERE relnamespace = '"DB_comic_inventory"'::regnamespace`,
    constraints: `SELECT contype, count(*) AS n, count(*) FILTER (WHERE NOT convalidated) AS invalid
      FROM pg_constraint WHERE connamespace = '"DB_comic_inventory"'::regnamespace GROUP BY contype`,
    duplicates: `SELECT
      (SELECT count(*) FROM (SELECT isbn FROM "MD_books" WHERE isbn IS NOT NULL GROUP BY isbn HAVING count(*) > 1) b) AS isbns,
      (SELECT count(*) FROM (SELECT code FROM "MD_locations" GROUP BY code HAVING count(*) > 1) l) AS codes,
      (SELECT count(*) FROM (SELECT book_id, location_id FROM "TD_book_inventory" GROUP BY book_id, location_id HAVING count(*) > 1) i) AS stocks,
      (SELECT count(*) FROM (SELECT receipt_no FROM "TD_stock_receipts" GROUP BY receipt_no HAVING count(*) > 1) r) AS receipts`,
    grants: `SELECT n.nspname AS table_schema, coalesce(r.rolname, 'PUBLIC') AS grantee, a.privilege_type, count(*)
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(c.relacl) a
      LEFT JOIN pg_roles r ON r.oid = a.grantee
      WHERE n.nspname IN ('DB_comic_inventory','staff_private') AND c.relkind IN ('r','v','p')
        AND (a.grantee = 0 OR r.rolname IN ('anon','authenticated'))
      GROUP BY n.nspname, r.rolname, a.privilege_type`,
  }
  const results = {}
  for (const [name, sql] of Object.entries(checks)) {
    results[name] = (await db.query(sql)).rows
    console.log(name, results[name])
  }
  await db.query('ROLLBACK')
  if (process.argv.includes('--runtime')) {
    const { access: [role], migrations: [schema], objects: [objects], staff: [staff] } = results
    const problems = []
    if (role.can_create || role.rolsuper || role.rolcreatedb || role.rolcreaterole ||
        role.rolbypassrls || role.rolreplication || Number(objects.owned)) problems.push('elevated database privileges')
    if (!schema.issue_channel || Number(schema.card_fields_of_9) !== 9 || !schema.assessments ||
        Number(schema.staff_tables_with_rls) < 5) problems.push('incomplete migrations or staff RLS')
    if (staff?.full_staff_read || staff?.staff_update || staff?.staff_manage || staff?.personal_info_read) {
      problems.push('excessive staff access')
    }
    if (process.env.GOOGLE_CLIENT_ID?.trim() && (!staff?.schema_usage || !staff.login_email_read)) {
      problems.push('missing staff login access')
    }
    if (results.grants.length) problems.push('public or Data API grants')
    if (results.constraints.some(row => Number(row.invalid))) problems.push('unvalidated constraints')
    if (Object.values(results.duplicates[0]).some(Number)) problems.push('duplicate keys')
    if (problems.length) {
      console.error('Runtime checks failed:', problems.join(', '))
      process.exitCode = 1
    } else console.log('Runtime checks passed')
  }
} catch (e) {
  console.error('Database audit failed', e.code ?? e.name)
  process.exitCode = 1
} finally {
  await db.end()
}
