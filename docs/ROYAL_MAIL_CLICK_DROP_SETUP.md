# Royal Mail Click & Drop API key setup for OriaFuture

## Important: no OAuth redirect URL is required

OriaFuture connects to **Royal Mail Click & Drop API** using the API authorisation key generated inside the seller's Click & Drop account. This is not an OAuth authorization-code integration.

If the Royal Mail API Portal asks for an application title, description, or OAuth Redirect URL(s), that is not the credential setup used by this OriaFuture connection. Do not enter an invented callback URL. Leave the OAuth Redirect URL(s) empty and create the Click & Drop API integration described below instead.

## Generate the API key in Click & Drop

1. Sign in to [Royal Mail Click & Drop](https://auth.parcel.royalmail.com/account/login).
2. Open **Settings → Integrations**.
3. Choose **Add a new integration**.
4. Select **Click & Drop API**.
5. Choose the default trading name and give the integration a recognisable name, such as `OriaFuture - Seller ABC`.
6. Save the integration.
7. Return to the Integrations list and expand/open the new Click & Drop API integration.
8. Copy the displayed API authorisation key. Keep it private.

Royal Mail notes that only one Click & Drop API integration can be created per Click & Drop account. The API key is displayed from that integration's row. If the integration is deleted and recreated, Royal Mail issues a new key and the OriaFuture connection must be updated.

Official instructions: [Integrating with the Click & Drop API](https://help.parcel.royalmail.com/hc/en-gb/articles/360011462338-Integrating-with-the-Click-Drop-API).

## Save the key in OriaFuture

1. Sign in to OriaFuture with a role allowed to manage seller shipping.
2. Open **Seller Shipping & Tracking**.
3. Select or create the Seller Profile that owns this Click & Drop account.
4. Under **Royal Mail Accounts**, enter a connection name and paste the API authorisation key.
5. Click **Save API Key Securely**.
6. When the connection appears as **PENDING**, click **Verify**.
7. After verification shows **CONNECTED**, open **eBay Account Mapping** and map this Royal Mail connection to the correct Production eBay account for the same seller.

Repeat for each seller's own Click & Drop account. Do not map one seller's Royal Mail key to another seller's eBay account.

## Security behavior

- The browser sends the API key to the authenticated OriaFuture Worker over HTTPS.
- The Worker validates the seller access and encrypts the key using the configured AES-256-GCM credential encryption key before storing ciphertext.
- The database table is server-only with RLS enabled and browser-role table privileges revoked.
- The API returns a masked key only; the plaintext key is never returned to the browser or written to application logs.
- Verification sends the raw key in the `Authorization` header to Royal Mail's Click & Drop API, as shown in Royal Mail's official documentation.
- Do not paste the API key into GitHub, chat, support tickets, or source code.

## Current integration boundary

The current connection flow verifies and stores the Click & Drop API key and supports read-only order retrieval in the scheduled discovery worker when its feature flag is enabled. It does not create Click & Drop orders, labels, or shipments.

The automatic tracking-to-eBay workflow is not yet enabled end-to-end. It still requires real seller API credentials, confirmation of the Royal Mail order reference against actual eBay order IDs, seller-specific eBay fulfillment write authorization, and the remaining safe sync/job processing work. Do not interpret a green **CONNECTED** status as proof that automatic eBay tracking upload is active.
