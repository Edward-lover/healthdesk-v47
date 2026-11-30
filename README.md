# Healthdesk

Healthdesk is an installable school clinic website built with HTML, CSS, JavaScript, and Appwrite. Students can request, view, and cancel appointments. Clinic administrators can confirm, cancel, and complete them. Students can read medical records shared with their Appwrite account.

## Open and install

Open this folder in Visual Studio Code and run:

```sh
node serve.mjs
```

Visit [127.0.0.1:8000](http://127.0.0.1:8000). Select **Appwrite Setup** and **Use Demo** to try booking and cancelling a sample appointment in the current browser. Use sample information in demo mode.

The site uses a web app manifest and both school icons. Open **Log In** and choose **Download App** to install Healthdesk on a supported device. The button opens the browser's install prompt where available and shows browser-specific instructions otherwise. The service worker caches site files only. Live accounts, appointments, and medical records require an internet connection.

## Deploy the website to Vercel

Import the GitHub repository into Vercel using the repository root. The included `vercel.json` serves the website files from the repository root. Add the resulting website hostname under Web Platforms in Appwrite for live clinic access.

## Connect the existing Appwrite project

1. Open the Healthdesk project in the [Appwrite Console](https://appwrite.io/projects/6b0c425e0008e0c678ae/overview). Copy the regional API endpoint from the project settings. Add a Web platform for `127.0.0.1` and for your HTTPS hostname when you host the site.
2. The production site at `healthdesk-v47.vercel.app` uses the existing Singapore Appwrite project by default. For a local preview or a different deployment, open **Appwrite Setup**, confirm the prefilled endpoint and IDs, then save.
3. Enable email/password authentication. In **Auth > Users**, create or select the intended administrator account and assign the `clinic-admin` label to it. Use a unique password that satisfies Appwrite's password policy. Student signups store username and student ID in their Appwrite account preferences. Those fields are self-reported.
4. Under **Databases > Appointments > Settings**, enable Row Security and give only the `clinic-admin` label table-level **Read**. Remove direct client Create, Update, and Delete access from this table and remove Update and Delete from existing rows that previously allowed them. Each existing student appointment needs row-level **Read** for its student's Auth user ID. The function sets that permission for new requests.
5. Under **Medical Records > Settings**, enable Row Security. Each record needs row-level **Read** for its student's Auth user ID. Avoid granting table-level Read to general users or guests. The view filters by `userId` and renders `recordType`, `recordDate`, and `description` from the existing Healthdesk format. Existing records require their correct student Auth ID and read permissions to appear.

## Deploy the appointment function

In Appwrite, create a Node.js 22 Function with ID `healthdesk-appointments`. Give **Execute** permission to signed-in Users and select the dynamic API-key scopes `rows.read` and `rows.write`. Set these environment variables:

| Name | Value for the existing Healthdesk project |
| --- | --- |
| `HEALTHDESK_DATABASE_ID` | `6b0c4cbf0015c63db588` |
| `HEALTHDESK_APPOINTMENTS_TABLE_ID` | `6b0c51d30024ccca011e` |
| `HEALTHDESK_APPOINTMENT_FORMAT` | `clinic` |

Package the function from this project folder:

```sh
tar -czf healthdesk-appointments.tar.gz appwrite-appointments.mjs
```

Upload the archive from **Create deployment > Manual** with entrypoint `appwrite-appointments.mjs`, then activate the deployment. Keep `healthdesk-appointments` as the **Appointment Function ID** in the website setup or update it if you chose another ID.

The `clinic` format follows the fields used in the earlier Healthdesk source. Check the existing table's column names and types before activating the function. It writes `appointmentId`, `userId`, `appointmentType` (Public/Private), `appointmentDate` (ISO date/time), `appointmentTime` (HH:mm), `reason`, `status`, `createdAt`, and `updatedAt`. Ensure `status` supports `Pending`, `Approved`, `Completed`, and `Cancelled`. Both appointment types are shared only with the booking student and authorized clinic staff.

For a new table using the planner's original schema, omit `HEALTHDESK_APPOINTMENT_FORMAT`. Use these columns and the same permissions:

| Key | Type | Size or values |
| --- | --- | --- |
| `title` | Varchar | 100 |
| `location` | Varchar | 120 |
| `date` | Varchar | 10 |
| `time` | Varchar | 5 |
| `status` | Enum | requested, scheduled, completed, cancelled |
| `type` | Enum | public, private |
| `reason` | Varchar | 500 |

Keep `type` and `reason` optional when adding columns to this older table so its existing rows remain valid.

[Appwrite Web setup](https://appwrite.io/docs/quick-starts/web) · [Manual function deployment](https://appwrite.io/docs/products/functions/deploy-manually) · [Appwrite permissions](https://appwrite.io/docs/advanced/security/permissions)

