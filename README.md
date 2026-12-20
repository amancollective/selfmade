<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/selfmade-logo.svg">
    <img src="assets/brand/selfmade-logo-on-light.svg" alt="Selfmade" width="300">
  </picture>
</p>

<p align="center"><b>The proposal, the project and the invoice, in one place.</b><br>One app for freelancers and small studios: proposals your client accepts online, the project with its tasks, hours and files, invoices they pay by card, and one portal page per client under your own name. You host it.</p>

<p align="center">
  <a href="https://amancollective.github.io/selfmade/app/"><b>Try the demo</b></a> ·
  <a href="#install-it">Install it</a> ·
  <a href="#the-client-portal">The client portal</a> ·
  <a href="#taking-card-payments">Taking card payments</a>
</p>

![On the left, Selfmade's project page for a made-up coffee brand's rebrand: tasks with their status, hours logged and files. On the right, the client's portal: the project's progress, the files shared with them and an invoice with a Pay by card button.](docs/example.png)

## What it does

Most freelancers keep proposals in one tool, tasks in another, hours in a third, files in a shared folder and invoices somewhere else, and copy the same client and the same numbers between them. Selfmade keeps them together, so each step starts from the one before.

1. **Proposal.** Write what you'll do, in parts with prices. Your client reads it on their portal and accepts it by typing their name.
2. **Project.** The accepted proposal becomes a project, with a task for each part. Log your hours, upload files, and choose which tasks and files the client sees.
3. **Invoice.** Turn the hours you haven't invoiced yet, or the proposal's parts, into an invoice in one click. The client pays it by card from their portal, or by bank transfer.

Also:

- **One portal per client.** A private link with their proposals, the progress of their projects, the files you share and their invoices, in your colour and under your studio's name. They don't need an account.
- **Hours you can't bill twice.** Hours on an invoice are marked as invoiced. Void the invoice and they're free to invoice again.
- **What's owed.** What's waiting to be paid and what's late, on the first screen.
- **Reports.** Money in by month for the last year, what you've been paid this year, hours by project, and who has paid you most.

[Try the demo](https://amancollective.github.io/selfmade/app/). It runs in your browser with a made-up design studio and three clients, and nothing is sent anywhere. Press **See what they see** on any client to view their portal.

**What it doesn't do.** Selfmade doesn't send emails: you copy the client's portal link and send it yourself, once, and they come back to the same page. It doesn't chase late invoices automatically, run a timer, or do accounting and tax returns. It's for one person or a small studio sharing one password.

## Install it

Your clients open their portal links, so Selfmade needs to run somewhere they can reach, with HTTPS.

**On Render:** fork this repository, then in [Render](https://render.com) choose **New**, then **Blueprint**, and pick your fork. When it asks, set `TZ` to your time zone, such as `Europe/Amsterdam`, so dates are right (you can leave `SELFMADE_STRIPE_KEY` empty). Once it's running, set `SELFMADE_PUBLIC_URL` to the address Render gave you, such as `https://selfmade-abcd.onrender.com`. Your data and files are kept on a disk, which needs one of Render's paid plans. Sign in with the `SELFMADE_PASSWORD` that Render made for you, under **Environment**.

**With Docker:**

```bash
docker build -t selfmade .
docker run -d -p 8080:8080 -v selfmade-data:/data \
  -e SELFMADE_PASSWORD='choose-a-long-password' \
  -e SELFMADE_PUBLIC_URL='https://clients.your-studio.com' \
  -e TZ='Europe/Amsterdam' \
  selfmade
```

Put it behind your usual HTTPS proxy, and set `SELFMADE_TRUST_PROXY=1` if the proxy is on another machine.

**To try it on your own computer:** you need [Node.js](https://nodejs.org) 22 or newer. Selfmade has no other dependencies.

```bash
git clone https://github.com/amancollective/selfmade.git
cd selfmade
npm start
```

Open [http://localhost:8080](http://localhost:8080). Without a password it only answers on that computer, so clients can't open their portals yet.

## First steps

1. In **Settings**, add your studio's name, email and website, your portal colour, your currency, your hourly rate, and your tax name and rate if you charge tax. Under **How to pay you**, add your bank details for transfers.
2. In **Clients**, add a client. Their page has their portal link.
3. Press **New proposal**, add the parts and prices, and press **Mark as sent**. Copy the client's portal link and send it to them by email.
4. When they accept, the project is waiting for you under **Projects**.

## The client portal

Each client has one link, such as `https://clients.your-studio.com/p/k3J9…`. It shows:

- proposals you've marked as sent, with **Accept** and **Decline** (accepting needs their name, and an expired proposal can't be accepted);
- each project's progress, the tasks you've marked **Client sees it**, and the files you've marked **Shared**;
- invoices you've marked as sent, with **Pay by card** when Stripe is set up, and your bank details.

Drafts, your notes, your hours, unshared tasks and unshared files never show. The link is long and random: anyone who has it can see the page, so send it only to your client. If it goes to the wrong person, press **make a new link** on the client's page, and the old one stops working. The page has no scripts and asks search engines not to list it.

## Taking card payments

Selfmade uses [Stripe Checkout](https://docs.stripe.com/payments/checkout): your client presses **Pay by card**, pays on Stripe's page, and comes back to their portal, and the invoice is marked paid. The money goes to your Stripe account and then your bank. Stripe charges its own fees (see Stripe's pricing page); Selfmade adds nothing.

1. Make a [Stripe](https://stripe.com) account, or sign in to yours.
2. In Stripe's Dashboard, open **Developers**, then **API keys**. Copy the **Secret key** (it starts with `sk_live_`), or make a restricted key with **Checkout Sessions: Write**, which is all Selfmade needs.
3. Paste it in Selfmade's **Settings** under **Card payments**, or set `SELFMADE_STRIPE_KEY` on the server.

To try it first, use a test key (`sk_test_...`) and [Stripe's test cards](https://docs.stripe.com/testing). Selfmade says when it's in test mode.

Selfmade records a card payment when the client comes back to their portal after paying, and it checks with Stripe first. If they close their browser before coming back, you'll see the payment in Stripe: open the invoice and record it under **Payments**.

## Settings

| Setting | What it does |
| --- | --- |
| `SELFMADE_PASSWORD` | Your password. Needed on any server. Without it, Selfmade only answers on the computer it runs on. |
| `SELFMADE_PUBLIC_URL` | The address clients use, such as `https://clients.your-studio.com`, for portal links and card payments. |
| `SELFMADE_STRIPE_KEY` | Optional. Your Stripe key, instead of entering it in the app. |
| `TZ` | Your time zone, such as `America/New_York`, so dates are right. |
| `SELFMADE_SECRET` | Optional. Signs your sign-in cookie. Set a long random value so sign-ins survive restarts. |
| `SELFMADE_DATA_DIR` | Where everything is kept. Default `./data`. |
| `SELFMADE_TRUST_PROXY` | Set to `1` behind a proxy such as Render's. |
| `PORT`, `HOST` | Where to listen. Default `127.0.0.1:8080`; use `HOST=0.0.0.0` on a server. |

Everything is kept in the data folder: `selfmade.json` (clients, proposals, projects and invoices), `config.json` (your details and Stripe key, readable only by the account running Selfmade) and `files/` (uploads, up to 100 MB each). Back up that folder.

## How totals are worked out

All amounts are kept in whole cents. Each line is quantity × price, rounded to the cent; hours are worth hours × the project's hourly rate at the time you logged them. A discount is taken off before tax. Tax is worked out once on the total and rounded to the cent (half a cent rounds up). Selfmade does the arithmetic, not tax advice.

## Making changes

```bash
npm test        # the data rules, the portal (one client never sees another's things), files, card payments with a pretend Stripe, and the browser copy
npm run build   # copy src/ into site/shared/engine.js after you change it; the app and the demo use that copy
```

The demo on GitHub Pages runs the same code as the server (`src/store.js` and `src/api.js`), on a pretend disk inside the browser tab. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Want help?

Selfmade is made by **Aman Dudeja**. If you'd like it set up for your studio, or help with the numbers behind it, get in touch at **[amandudeja.com](https://amandudeja.com)**.

## Licence

Selfmade is released under the [GNU Affero General Public Licence v3.0](LICENSE). You can use it and change it for free. If you change it and offer it to other people as a hosted service, you must share your changes under the same licence. We chose the AGPL so a tool that freelancers run their business on stays open, even when someone runs it for them as a paid service.

The fonts are under the SIL Open Font Licence (see [site/fonts](site/fonts/README.md)). The studio, clients and projects in the demo are made up. Stripe is a trademark of its owner, and Selfmade isn't connected with it. The Selfmade name and logo identify this project; see [docs/brand.md](docs/brand.md) for how to use them.

## Contributing

Bug reports, ideas and fixes are welcome, especially from freelancers who've outgrown spreadsheets. Start with [CONTRIBUTING.md](CONTRIBUTING.md).
