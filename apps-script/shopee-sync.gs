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
 *     The first runs fetch all older Shopee emails, about 4.5 minutes of work per run.
 *
 * Each synced thread gets the Gmail label "ComicInventory/Synced", so it is not sent again.
 * To re-send everything, remove that label from the threads (the server ignores duplicates).
 *
 * Run `repairShopeeOrders` once after a server fix to the email reader: it asks the server which
 * orders were read wrong and sends just those orders' emails again, so their items are read anew.
 */

// Every Shopee email not yet synced, any age. The server skips anything that is not an order.
var SEARCH = 'from:info@mail.shopee.co.th -label:comicinventory-synced';
var LABEL = 'ComicInventory/Synced';
var THREADS_PER_PAGE = 50;
var EMAILS_PER_REQUEST = 5;
var TIME_BUDGET_MS = 4.5 * 60 * 1000; // Apps Script stops a run at 6 minutes; the next run carries on
var PAUSE_MS = 2100;                    // the server accepts about 30 requests a minute from the script

function syncShopeeOrders() {
  var props = PropertiesService.getScriptProperties();
  var apiUrl = props.getProperty('API_URL');
  var key = props.getProperty('SYNC_KEY');
  if (!apiUrl || !key) throw new Error('Set API_URL and SYNC_KEY in Project Settings → Script properties');

  var started = Date.now();
  var label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  var totals = { threads: 0, saved: 0, duplicate: 0, skipped: 0 };
  var outOfTime = false;

  // synced threads get the label and drop out of the search, so always read the first page again
  while (!outOfTime) {
    var threads = GmailApp.search(SEARCH, 0, THREADS_PER_PAGE);
    if (!threads.length) break;
    for (var t = 0; t < threads.length; t++) {
      if (Date.now() - started > TIME_BUDGET_MS) { outOfTime = true; break; }
      var emails = threads[t].getMessages().map(function (m) {
        // styles are most of the size and the server does not need them
        var body = m.getBody().replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<head[\s\S]*?<\/head>/i, '');
        return { id: m.getId(), date: m.getDate().toISOString(), subject: m.getSubject(), body: body };
      });
      for (var i = 0; i < emails.length; i += EMAILS_PER_REQUEST) {
        var r = post_(apiUrl, key, emails.slice(i, i + EMAILS_PER_REQUEST));
        totals.saved += r.saved; totals.duplicate += r.duplicate; totals.skipped += r.skipped;
      }
      threads[t].addLabel(label); // only after every email in the thread was accepted
      totals.threads++;
    }
  }
  Logger.log('Threads %s · saved %s · already synced %s · not an order %s%s', totals.threads, totals.saved, totals.duplicate, totals.skipped,
    outOfTime ? ' · more left: run again (the trigger does it every 10 minutes)' : ' · all caught up');
}

function post_(apiUrl, key, emails) {
  for (var attempt = 0; ; attempt++) {
    Utilities.sleep(PAUSE_MS);
    var res = UrlFetchApp.fetch(apiUrl, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'X-Sync-Key': key },
      payload: JSON.stringify({ emails: emails }),
      muteHttpExceptions: true,
    });
    var code = res.getResponseCode();
    if (code === 200) return JSON.parse(res.getContentText());
    if ((code === 429 || code >= 500) && attempt < 2) { Utilities.sleep(60000); continue; }
    throw new Error('Comic Inventory API returned ' + code + ': ' + res.getContentText().slice(0, 200));
  }
}

// Sends again the emails of the orders the server lists as read wrong (GET <API_URL>/repair).
function repairShopeeOrders() {
  var props = PropertiesService.getScriptProperties();
  var apiUrl = props.getProperty('API_URL');
  var key = props.getProperty('SYNC_KEY');
  if (!apiUrl || !key) throw new Error('Set API_URL and SYNC_KEY in Project Settings → Script properties');
  var res = UrlFetchApp.fetch(apiUrl.replace(/\/+$/, '') + '/repair', { headers: { 'X-Sync-Key': key }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Comic Inventory API returned ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  var orders = JSON.parse(res.getContentText()).orders || [];
  var started = Date.now();
  var totals = { orders: 0, repaired: 0, notFound: 0 };
  for (var o = 0; o < orders.length; o++) {
    if (Date.now() - started > TIME_BUDGET_MS) break;
    var threads = GmailApp.search('from:info@mail.shopee.co.th "' + orders[o] + '"', 0, 10);
    var emails = [];
    threads.forEach(function (thread) {
      thread.getMessages().forEach(function (m) {
        if (m.getSubject().indexOf(orders[o]) < 0 && m.getPlainBody().indexOf(orders[o]) < 0) return;
        var body = m.getBody().replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<head[\s\S]*?<\/head>/i, '');
        emails.push({ id: m.getId(), date: m.getDate().toISOString(), subject: m.getSubject(), body: body });
      });
    });
    if (!emails.length) { totals.notFound++; continue; }
    for (var i = 0; i < emails.length; i += EMAILS_PER_REQUEST) totals.repaired += post_(apiUrl, key, emails.slice(i, i + EMAILS_PER_REQUEST)).repaired || 0;
    totals.orders++;
  }
  Logger.log('Orders to repair %s · sent %s · repaired %s · emails not found %s%s', orders.length, totals.orders, totals.repaired, totals.notFound,
    totals.orders + totals.notFound < orders.length ? ' · more left: run it again' : '');
}

function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncShopeeOrders') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncShopeeOrders').timeBased().everyMinutes(10).create();
}
