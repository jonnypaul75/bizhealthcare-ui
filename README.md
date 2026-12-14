# BizSuite Health-Care Web

Vite + React + TypeScript frontend for the BizSuite Health-Care API.

## Run locally

1. Install Node.js 20 or newer.
2. From this directory, install dependencies:

```powershell
npm install
```

3. Copy `.env.example` to `.env` and set the API URL:

```dotenv
VITE_API_URL=https://bizhealthcare.runasp.net/
```

Use `http://localhost:5284` if the API is running on its HTTP profile.

4. Start the frontend:

```powershell
npm run dev
```

Open the URL printed by Vite, normally `http://localhost:5173`.

## Available screens

- Sign in with `POST /api/auth/login`
- Register with `POST /api/auth/register`
- Protected contacts list with `GET /api/Contacts`
- Create contacts with `POST /api/Contacts`
- Delete contacts with `DELETE /api/Contacts/{id}`
- Logout with `POST /api/auth/logout`

Registration requires the GUID of an existing active tenant. The API must allow the Vite development origin in its CORS configuration. For the default Vite port, add `http://localhost:5173` to `Cors:AllowedOrigins` in the API configuration.

## Widget lab orders

Appointment booking, lab-test booking, text chat and voice chat can be enabled independently per clinic. Platform admins allow channels per clinic; tenant admins can enable or disable each available channel. Existing channels remain enabled by default for backward compatibility. The platform controls the widget's master switch and plan limits. At least one available channel must remain enabled when the widget is on. Older saved widget settings inherit the appointment-booking setting for lab booking until explicitly changed. Hosted widgets fetch current channel settings and accent color on page load, including embeds created before these controls; previews use their preview settings. The launcher is hidden if the widget is disabled or no channel is available. Previously cached or self-hosted copies of the widget script must be refreshed or updated. Other embed appearance settings still require an updated snippet.

Lab tests and prices come from the clinic's active test catalogue. Collection times are requests, not reserved availability; the clinic must confirm the requested time and any home-collection fee. Admins and receptionists with appointment access can create in-house bookings for existing patients and review both online and in-house bookings under Clinical / Lab Bookings. Staff can edit collection details and order status, or remove bookings without linked samples, results, reports or invoices. In-house bookings are assigned to the active main clinic automatically. Online and in-house bookings share a per-clinic sequential `LAB-` order number. This menu inherits appointment access.

Completing an appointment or lab booking creates an invoice or refreshes its existing unpaid invoice while retaining its number. Reopening an unpaid booking keeps the invoice. After any payment, the booking and its status are locked; an appointment's prescription is also locked. Existing invoice PDFs must be regenerated when the invoice changes.

Existing databases must run the backend migration `Database/Migrations/20261206_LabBookingCollection.sql` before deploying this version of the API.

## Production build

```powershell
npm run build
npm run preview
```
