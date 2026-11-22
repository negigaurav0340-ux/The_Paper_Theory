# Orders, emails and inventory: setup and daily use

This update adds direct ordering on the website, order alerts in your Gmail inbox, an orders panel, a list of emails people gave you, an inventory for stock placed with two partner shops, and a rebuilt analytics dashboard.

## Your new pages

| Page | What it is for | Who can open it |
|---|---|---|
| `https://thepapertheory.in/orders.html` | Orders, payment QR, order emails, visitor emails | You (owner password), or one order from its alert email |
| `https://thepapertheory.in/inventory.html` | Record and update stock in each section | You (owner password) |
| A section's private link (copied from the inventory page) | That section's stock list, with a form to report sales | Whoever you send the link to |
| `https://thepapertheory.in/admin.html` | Analytics dashboard | You (owner password) |

The owner password is the same `CATALOGUE_ADMIN_PASSWORD` you already use for the store editor.

## One-time setup in Vercel

Open your Vercel project → Settings → Environment Variables.

1. **Storage (skip if analytics or reviews already work).** `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` from a free Upstash Redis database. Orders, emails and inventory are stored there.
2. **Owner password (skip if already set).** `CATALOGUE_ADMIN_PASSWORD`.
3. **Email from thepapertheory.in@gmail.com.**
   1. Sign in to that Gmail account and turn on 2-Step Verification (Google Account → Security).
   2. Open `https://myaccount.google.com/apppasswords`, create an app password named "Website orders" and copy the 16 letters.
   3. Add the variable `MAIL_APP_PASSWORD` with those 16 letters.
4. Redeploy once.

Never put the app password in a file, in GitHub or in a chat. It lives only in Vercel.

Optional variables: `MAIL_USER` (sending address; default `thepapertheory.in@gmail.com`), `ORDER_ALERT_EMAIL` (where new-order alerts go; default is the same inbox), `MAIL_FROM_NAME` (default `The Paper Theory`), `SITE_URL` (default: the address the order was placed on).

After the redeploy, open `/orders.html` → **Payment & email** → **Send a test email to my inbox**.

## Add your payment QR

`/orders.html` → **Payment & email**. Enter your UPI ID and the name on the account, upload the QR image from your UPI app, and save. The QR is attached inside every payment email. You can replace it at any time.

Until a QR or UPI ID is saved, the confirmation email asks the customer to reply for payment details.

## How an order flows

1. A shopper fills the bag and delivery details and presses **Place order**. Email is now required at checkout. No payment is taken on the website.
2. The order is saved, and **you** get an email from thepapertheory.in@gmail.com with the items, address, phone and email, and a **Review & confirm this order** button. Replying to that email writes to the customer.
3. The button opens the order in the panel. Set the shipping charge (0 for free), add an optional message, and press **Confirm & email payment request**.
4. The customer now receives their order details, the amount to pay, your QR code and UPI ID. Nothing is emailed to a customer before you confirm.
5. When the money arrives, press **Mark as paid & email receipt**. Revenue appears in analytics at this point.
6. When you dispatch, enter the courier and tracking number and press **Mark as shipped & email tracking**.

Orders at or above the free-shipping amount for India arrive with shipping already set to free. The server takes prices from your published catalogue, not from the shopper's browser; an item it cannot match is flagged "Price not matched to catalogue" for you to check.

**Add an order** in the panel records orders you took on WhatsApp, Instagram or in person, so the panel and revenue stay complete. No email is sent for those.

"Confirm order on WhatsApp" and the order PDF are still in the bag as a second option, and the bag points shoppers to WhatsApp if the order desk cannot be reached.

## Visitor emails

A website cannot see a visitor's email address unless the visitor types it. The **Visitor emails** tab lists everyone who placed an order or signed up in the new "New drops, first" box in the footer, with name, city, order count and the source they came from. You can search, copy all addresses or export a CSV. Anonymous visits (source, device, pages, approximate city) stay in Analytics.

## Inventory by section

1. Open `/inventory.html`. It starts with two sections. Rename them, and press **+ Add section** for every extra shop, stall or shelf you want to track (up to 20). **Remove section** deletes a section and its rows.
2. Press **+ Add product** for each product you hand over: section, product, price, quantity, and the date given. Choose a product from the website, which fills its price, or choose **Other product (not on the website)** and type any name.
3. Press **Save changes**.
4. Each section has a **private link**. Press **Copy link** and send it to that shop. The link opens their list directly; there is no access code to type.

**Sales updates from a shop.** On its page a shop changes the "Sold so far" number beside each product, adds an optional message, and presses **Send sales update**. Your inventory updates straight away and you get an email listing what changed, how many more were sold and what is left. The section card in your inventory shows the date and size of the last update. A shop can change only its own sold numbers, and never above the quantity you gave.

**Keep the links private.** Anyone who has a section's link can see that list and send an update. If a link gets out, press **Reset link** and save: the old link stops working and a new one appears.

You can still edit **Sold** yourself; "Left", stock value and sold value are worked out for you.

## What is stored

Orders hold the customer's name, phone, email, delivery address and items. They are kept in your Upstash database until you delete them from the panel. Analytics events remain anonymous. Tell customers how you use their details in your privacy wording.

## New products in this update

Four 12-sticker sheets were added the same way as earlier packs (product, pack, 48 individual catalogue codes, product pages, sitemap): Cute Ghost Moods (`GHOST-001…012`), Capybara Calm (`CAPY-…`), Girl Who Codes (`GCODE-…`) and Dev Life (`DEV-…`). They follow the existing sheet pricing of ₹99 regular / ₹199 holographic and the 3 × 4, 2-inch description. Change any of it in the store editor.

## Bundle offer, delivery line, reviews and share links

- **Any 3 sheets for ₹249.** Every three regular ₹99 sticker sheets in a bag cost ₹249 together. The bag shows the saving and tells a shopper who is one or two sheets short. The server applies the same rule, so the order, your alert email and the payment email all carry the "Bundle saving" line. Holographic sheets and non-sticker products are not part of it. To change or stop the offer, edit `bundleOffer` at the end of `js/products.js` (quantity, price, eligiblePrice), or delete that block.
- **Shipping:** free from ₹599 (was ₹699); below that you set the charge when you confirm the order. The figure lives in `freeShippingThreshold` in `js/products.js`.
- **Dispatch and damage line.** The bag, each product window and each product page say: dispatch usually takes 2–4 business days, and what to send if an item arrives damaged.
- **Review request.** The "order shipped" email ends with a Leave a review button for the product bought.
- **Share links.** Analytics has a "Share links" box that builds a link to any product page with the source and post name attached, so each post shows up by name in your traffic report.

## Checks

`npm run check` now also runs `scripts/verify-orders.cjs`, which tests the order flow, emails, access rules and inventory against an in-memory database with no network.

## Custom name stickers (₹99 per A4 sheet)

"Custom Name Stickers · Birthdays & Return Gifts" (`CUS-001`) costs ₹99 per A4 sheet, with as many stickers as fit on the sheet at the size the customer picks. A shopper presses Personalise, chooses the sticker size and number of sheets, writes a short brief (name, age or message, theme, date needed) and places the order like any other.

- The order arrives in the Orders panel and your alert email with the brief in the item details and the price already worked out.
- Send the customer a design preview before printing. If the job needs more than the sheet price, add it in **Extra / discount** when you confirm.
- Change the price in the store editor, the same way as the sticker packs.
- The two product photos show a real order with a child's first name on it. Check the family is happy for it to be shown, or replace the photos.

## Ram Mandir light boxes

Two light boxes were added to the Light Boxes category at ₹999, the same as the other A4 light boxes: "Ram Mandir Waterfall" (`LIT-RAM-WATERFALL`) and "Jai Shri Ram Mandir" (`LIT-RAM-JAI`). Each has a light-off and a light-on picture cut from your photos, and both appear in the light box showcase on the home page, on `light-boxes.html` and on their own product pages. Change the price or wording in the store editor.

## Play & win game and coupons

Open `/orders.html` → **Coupons & game**.

- **The game.** The wheel opens as a pop-up a few seconds after the home page loads, with a cross to close it. It opens by itself once; after a visitor closes it, it stays away for three days, and it never reopens for someone who has played. A "Spin the wheel" banner on the home page reopens it at any time. A visitor enters an email and spins once; the prize is chosen on the server using the chances you set, and a winner gets a one-time coupon code tied to that email. Their email is added to Visitor emails with the source "play-and-win".
- **Chances.** Out of every 100 spins the starting set-up gives: 10% off 60, better luck next time 15, 10% off the next order 12, 20% off 8, special gift 4, 50% off 1. Change any number, rename prizes, add or remove them, then press Save game. A prize set to 0 is removed from the wheel, so the wheel never shows something nobody can win. The page tells players that prizes are not equally likely.
- **Limits.** One spin per email (asking again returns the same prize), 3 spins a day per connection, 500 a day in total. Prize coupons last 14 days (next-order coupons at least 60); change the days in the same tab. Untick "Game is open on the website" to switch the game off.
- **Your own coupons.** "Make a coupon" creates a code such as `WELCOME10`: percent off or a special gift, how many times it can be used, an expiry date, and optionally one customer email. Tick **Show on website** to list it in the Offers section of the home page; leave it unticked to hand the code out yourself.
- **Using a coupon.** The shopper types the code in the bag, or presses "Use it in my bag" after winning. The bag shows the saving, and the server works it out again when the order is placed: a percentage off the priced items after the bundle saving, never off shipping. One coupon per order.
- **In your orders.** The alert email, the order in the panel and the customer's payment email all show the coupon line. A "Special gift" coupon changes no price; the order says "Add the gift" so you remember to pack one. Cancelling an order frees its coupon to be used again.
- **All coupons** lists every code with who can use it, how often it was used and when it expires. Turn one off or delete it there.

## Reviews

The site only shows reviews that customers submit themselves through the form on each product, after you approve them in `review-manager.html`. Nothing is pre-filled. The "order shipped" email asks each buyer for one.

## Size and loading (November)

- Unused PNG copies of images that already had a lighter WebP version were removed; the site went from about 97 MB to about 46 MB.
- Old links to a removed `.png` under `/assets/` are answered with the `.webp` file (`rewrites` in `vercel.json`).
- Images under `/assets/` are cached by browsers for a day, so a returning visitor does not download them again. If you replace an image, give the new file a new name so everyone sees it straight away.

## Web addresses without .html

On the live site every page now answers at a clean address: `thepapertheory.in/orders`, `/inventory`, `/admin`, `/owner`, `/stock?place=a`, `/products/cute-ghost` and so on. The old `.html` addresses still work and forward to the clean ones, so existing links, bookmarks and QR codes keep working. The sitemap, the share-link builder and the links in your emails use the clean form. This is the `cleanUrls` setting in `vercel.json`.

The two old forwarding pages, `product-manager.html` and `catalogue-manager.html`, and their four unused style and script files were removed. Their addresses forward to the store editor.
