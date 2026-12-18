/**
 * Comic Inventory · Shopee order sync (Google Apps Script)
 *
 * Runs inside the Gmail account that receives Shopee's order emails and sends new ones
 * to the Comic Inventory API, which reads the order number, status, items and amounts.
 *
 * Setup (once, in the shop's Gmail account):
 *  1. Open https://script.google.com → New project → paste this file.
 *  2. Project Settings → Script properties → add
 *       API_URL   https://<your-site>.vercel.app/api/shopee/ingest
 *       SYNC_KEY  the same value as SHOPEE_SYNC_KEY on the server (at least 32 characters)
 *  3. Run `syncShopeeOrders` once and allow the permissions it asks for.
 *  4. Run `installTrigger` once: it then runs every 10 minutes by itself.
 *
 * Each synced thread gets the Gmail label "ComicInventory/Synced", so it is not sent again.
 * To re-send everything, remove that label from the threads (the server ignores duplicates).
 */

var SEARCH = 'from:info@mail.shopee.co.th "หมายเลขคำสั่งซื้อ" -label:comicinventory-synced newer_than:60d';
var LABEL = 'ComicInventory/Synced';
var THREADS_PER_RUN = 30;
var EMAILS_PER_REQUEST = 5; // keeps each request well under the server's 4 MB limit

function syncShopeeOrders() {
  var props = PropertiesService.getScriptProperties();
  var apiUrl = props.getProperty('API_URL');
  var key = props.getProperty('SYNC_KEY');
  if (!apiUrl || !key) throw new Error('Set API_URL and SYNC_KEY in Project Settings → Script properties');

  var label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  var threads = GmailApp.search(SEARCH, 0, THREADS_PER_RUN);
  var totals = { saved: 0, duplicate: 0, skipped: 0 };

  threads.forEach(function (thread) {
    var emails = thread.getMessages().map(function (m) {
      return { id: m.getId(), date: m.getDate().toISOString(), subject: m.getSubject(), body: m.getBody() };
    });
    for (var i = 0; i < emails.length; i += EMAILS_PER_REQUEST) {
      var res = UrlFetchApp.fetch(apiUrl, {
        method: 'post',
        contentType: 'application/json',
        headers: { 'X-Sync-Key': key },
        payload: JSON.stringify({ emails: emails.slice(i, i + EMAILS_PER_REQUEST) }),
        muteHttpExceptions: true,
      });
      var code = res.getResponseCode();
      if (code !== 200) throw new Error('Comic Inventory API returned ' + code + ': ' + res.getContentText().slice(0, 200));
      var r = JSON.parse(res.getContentText());
      totals.saved += r.saved; totals.duplicate += r.duplicate; totals.skipped += r.skipped;
    }
    thread.addLabel(label); // only after every email in the thread was accepted
  });
  Logger.log('Threads: %s · saved %s · already synced %s · not an order %s', threads.length, totals.saved, totals.duplicate, totals.skipped);
}

function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncShopeeOrders') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncShopeeOrders').timeBased().everyMinutes(10).create();
}
