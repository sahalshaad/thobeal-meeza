# Setup

1. Create a Supabase project.
   - **New database:** Run `schema.sql`, `migration_physical_shop.sql`, `migration_crm.sql`, `migration_purchases_production.sql`, `migration_employees.sql`, `migration_employee_records.sql`, and `migration_dashboard.sql` in the SQL Editor.
   - **Existing database:** Take a backup first (Dashboard → Database → Backups or `pg_dump`), then run `migration_ready_made.sql`, `migration_storefront_cms.sql`, `migration_physical_shop.sql`, `migration_crm.sql`, `migration_purchases_production.sql`, `migration_employees.sql`, `migration_employee_records.sql`, and `migration_dashboard.sql` (non-destructive; preserves existing data).
2. Authentication > Users > Add user (your Owner email/password, plus any Cashier accounts).
3. In the SQL Editor:
   - Owner: `insert into admins select id from auth.users where email = 'OWNER_EMAIL';` and `insert into staff_profiles (user_id, display_name, role, max_discount_pct, max_discount_qar) select id, 'Owner', 'owner', 100, 999999.99 from auth.users where email = 'OWNER_EMAIL';`
   - Cashier: assign role and discount limits inside **Store Console → Staff & Roles** (or insert into `staff_profiles` with `role = 'cashier'`).
4. Put the Supabase project URL and anon key in `config.js`.
5. Deploy this folder to Vercel (framework: Other).
   - Storefront (EN): `/`
   - Storefront (AR / RTL): `/ar/`
   - Admin panel (not linked publicly, marked `noindex, nofollow` + `X-Robots-Tag`): `/admin.html`

## Updating the Site URL (Vercel → Custom Domain)

The site URL is controlled from `siteUrl` in `config.js`. Once deployed on Vercel (and later when you connect `https://thobealmeeza.qa`), run:

```bash
node scripts/update-site-url.mjs https://your-project.vercel.app
```

and later:

```bash
node scripts/update-site-url.mjs https://thobealmeeza.qa
```

This updates `config.js`, `index.html`, `ar/index.html`, `robots.txt`, `sitemap.xml`, and `llms.txt` in one step.

Until Supabase credentials are filled into `config.js`, the storefront shows four sample ready-made dress collections and sends orders via WhatsApp.
