# School Carnival Ticket Website

Cloud-ready ticket system for school events with:

- Buyer accounts
- Telebirr/CBE payment instructions
- Screenshot payment proof upload
- Admin approve/reject queue
- Per-ticket unique QR + short code generation
- Gate verification with one-time use enforcement
- Downloadable PDF tickets
- Camera-based QR scanning at gate

## Quick Start

1. Install dependencies:
   - `npm install`
2. Configure environment:
   - Copy `.env.example` to `.env`
   - Fill payment account values and secrets
3. Start:
   - `npm run dev`
4. Open:
   - Buyer: `http://localhost:3000`
   - Admin: `http://localhost:3000/admin.html`
   - Gate: `http://localhost:3000/gate.html`

## Default Staff Accounts

Set in `.env`:

- `ADMIN_EMAIL`, `ADMIN_PASSWORD`
- `GATE_EMAIL`, `GATE_PASSWORD`

These are auto-created on first server run.

## API Highlights

- `POST /api/auth/register` buyer registration
- `POST /api/auth/login` login for all roles
- `POST /api/orders` create pending order
- `POST /api/orders/:orderId/proof` upload screenshot proof
- `GET /api/admin/pending` admin pending queue
- `POST /api/admin/orders/:orderId/approve` approve and generate N tickets
- `POST /api/gate/verify` verify and consume ticket
- `GET /api/tickets/:ticketId/pdf` download printable ticket PDF

## Deployment (Low Cost)

- **Frontend + API**: [Render](https://render.com/) web service
- **Storage**: local disk works for testing; for production, move `uploads/` to object storage (Cloudinary/Supabase Storage)
- **Database**: JSON/local by default, optional Postgres provider included

### Render setup

1. Push project to GitHub.
2. Create new Render Web Service.
3. Build command: `npm install`
4. Start command: `npm start`
5. Add environment variables from `.env.example`.
6. Set `BASE_URL` to your Render URL.

## Lebawi Branding

This implementation is prefilled with:

- School: **Lebawi International Academy**
- Website: [https://lebawi.com/](https://lebawi.com/)
- Tagline: **Knowledge Acquisition & Ethio-Centric Values**
- Ticket price: **800 ETB**
- TeleBirr: **+251979272130**
- CBE: **1000123456764**

## Production Providers

### Postgres

1. Set `DATABASE_PROVIDER=postgres`
2. Set `DATABASE_URL=<your_neon_or_supabase_url>`
3. Run SQL in `db/schema.sql`

### Cloudinary Uploads

1. Set `STORAGE_PROVIDER=cloudinary`
2. Set `CLOUDINARY_URL=<your_cloudinary_url>`
3. Screenshot uploads will use Cloudinary URL after local fallback.
