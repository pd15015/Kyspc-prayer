/**
 * KYSPC 「중고등부 겨울 수련회 합심기도」 — Google Sheets + Apps Script 웹앱
 *
 * 시트
 *  - Config       : key | value  (title, subtitle, badge, buttonText, prayerTitle, dates)
 *  - PrayerTopics : ID | Date | Text | SortOrder | Status   (Date = ALL 또는 YYYY-MM-DD)
 *  - Signups      : ID | CreatedAt | Date | Name | Note | ClientToken | Status
 *  - Settings     : key | value  (admin_pin)
 *
 * API (GET · POST 모두 지원, GET 에 callback=함수명 을 주면 JSONP)
 *  - ?api=list                                   → { ok, config, dates, prayerTopics, signups, serverTime }
 *  - ?api=admin_list&pin=<PIN>                   → list 와 같은 내용(관리자 확인용)
 *  - ?api=signup&name=..&dates=2026-12-27,2026-12-28&note=..&token=..   (POST JSON 가능)
 *  - ?api=cancel&id=..&token=..   (또는 &pin=<PIN>)               → Status = cancelled
 *  - ?api=saveConfig&pin=<PIN>&title=..&subtitle=..&badge=..&buttonText=..&prayerTitle=..&dates=..
 *  - ?api=saveTopic&pin=<PIN>&date=ALL|2026-12-27&text=..&id=..   → 추가 / 수정
 *  - ?api=deleteTopic&pin=<PIN>&id=..                             → Status = deleted
 *  - ?api=admin_purge&pin=<PIN>                                   → cancelled 신청 행 정리
 *
 * 초기값(수련회 날짜·문구·기도제목)은 아래 DEFAULT_* 상수에 있고,
 * 배포 후에는 시트 Config / PrayerTopics 탭이나 앱의 관리자 화면에서 바꾸면 된다.
 */

var TZ = 'America/New_York';
var CONFIG_SHEET = 'Config';
var TOPICS_SHEET = 'PrayerTopics';
var SIGNUPS_SHEET = 'Signups';
var SETTINGS_SHEET = 'Settings';

var CONFIG_HEADERS = ['key', 'value'];
var TOPIC_HEADERS = ['ID', 'Date', 'Text', 'SortOrder', 'Status'];
var SIGNUP_HEADERS = ['ID', 'CreatedAt', 'Date', 'Name', 'Note', 'ClientToken', 'Status'];
var SETTINGS_HEADERS = ['key', 'value'];

var DEFAULT_ADMIN_PIN = 'ADMIN_PIN_HERE';   // 공개 저장소용 자리표시자. 실제 값은 시트 Settings.admin_pin 에 있다.
var MAX_NAME = 30;
var MAX_NOTE = 200;
var MAX_TOKEN = 80;
var MAX_TOPIC = 200;
var MAX_TITLE = 80;
var MAX_SUBTITLE = 140;
var MAX_TEXT = 40;

/** 수련회 기본 날짜 — Config.dates 가 비었거나 처음 만들 때만 쓰인다. */
var DEFAULT_DATES = [
  { date: '2026-12-27', label: '12/27 (주일)', sublabel: '첫째 날' },
  { date: '2026-12-28', label: '12/28 (월)',   sublabel: '둘째 날' },
  { date: '2026-12-29', label: '12/29 (화)',   sublabel: '셋째 날' },
  { date: '2026-12-30', label: '12/30 (수)',   sublabel: '넷째 날' }
];

var DEFAULT_CONFIG = {
  title: '2026 중고등부 겨울 수련회 합심기도',
  subtitle: '12월 27일(주일) – 30일(수) · 함께 기도로 동역해요',
  badge: 'KYSPC YOUTH GROUP',
  buttonText: '이날 합심기도로 함께하겠습니다',
  prayerTitle: '함께 드릴 기도제목'
};

/** 처음 만들 때 넣는 전체 공통(ALL) 기도제목 */
var DEFAULT_TOPICS = [
  { date: 'ALL', text: '수련회 가운데 모든 학생과 인도자가 안전하고 건강하게 지켜 주시도록' },
  { date: 'ALL', text: '말씀과 찬양 가운데 하나님을 깊이 만나는 시간이 되도록' },
  { date: 'ALL', text: '선생님과 인도자들에게 지혜와 체력을 허락해 주시도록' },
  { date: 'ALL', text: '수련회를 마치고 돌아와서도 신앙의 열매가 이어지도록' }
];

/* ─────────────────────────  웹앱 진입점  ───────────────────────── */

function doGet(e) {
  return respond_(e, true);
}

function doPost(e) {
  return respond_(e, false);
}

function respond_(e, isGet) {
  var params = {};
  var p = (e && e.parameter) ? e.parameter : {};
  for (var k in p) {
    if (p[k] !== '' && p[k] !== null && p[k] !== undefined) params[k] = p[k];
  }
  if (!isGet && e && e.postData && e.postData.contents) {
    var body = null;
    try { body = JSON.parse(e.postData.contents); } catch (err) { body = null; }
    if (body && typeof body === 'object') {
      for (var b in body) params[b] = body[b];
    }
  }

  var out;
  try {
    out = route_(params);
  } catch (err) {
    out = { ok: false, error: '서버 오류: ' + errText_(err) };
  }

  var json = JSON.stringify(out);
  var cb = String(params.callback || '').trim();
  if (cb && /^[A-Za-z_$][A-Za-z0-9_$.]*$/.test(cb)) {
    return ContentService.createTextOutput(cb + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}

function route_(params) {
  var api = String(params.api || params.action || 'list').trim().toLowerCase();
  if (!api || api === 'list') return list_(params);
  if (api === 'admin_list' || api === 'adminlist') return adminList_(params);
  if (api === 'signup' || api === 'add') return signup_(params);
  if (api === 'cancel' || api === 'admin_delete' || api === 'admindelete') return cancel_(params);
  if (api === 'saveconfig' || api === 'save_config') return saveConfig_(params);
  if (api === 'savetopic' || api === 'save_topic') return saveTopic_(params);
  if (api === 'deletetopic' || api === 'delete_topic') return deleteTopic_(params);
  if (api === 'admin_purge' || api === 'adminpurge') return adminPurge_(params);
  return { ok: false, error: '알 수 없는 요청입니다: ' + api };
}

/* ─────────────────────────  공개 목록  ───────────────────────── */

function list_(params) {
  return listPayload_();
}

function adminList_(params) {
  var pin = String(firstParam_(params, ['pin', 'PIN']) || '').trim();
  if (!pin || pin !== readAdminPin_()) return { ok: false, error: '관리자 PIN이 맞지 않습니다.' };
  var payload = listPayload_();
  payload.admin = true;
  return payload;
}

function listPayload_() {
  var conf = readConfig_();
  var topics = publicTopics_(readTopics_(getPrayerTopicsSheet_()));
  var signups = publicSignups_(readSignups_(getSignupsSheet_()));
  return {
    ok: true,
    config: {
      title: conf.title,
      subtitle: conf.subtitle,
      badge: conf.badge,
      buttonText: conf.buttonText,
      prayerTitle: conf.prayerTitle
    },
    dates: conf.dates,
    prayerTopics: topics,
    signups: signups,
    serverTime: Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss')
  };
}

function publicSignups_(rows) {
  var active = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (r.status !== 'active') continue;
    active.push({
      id: r.id,
      createdAt: r.createdAt,
      date: r.date,
      name: r.name,
      note: r.note,
      clientToken: r.clientToken,
      status: r.status
    });
  }
  active.sort(function (a, b) {
    if (a.date < b.date) return -1;
    if (a.date > b.date) return 1;
    if (a.createdAt < b.createdAt) return -1;
    if (a.createdAt > b.createdAt) return 1;
    return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
  });
  return active;
}

function publicTopics_(rows) {
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].status !== 'active') continue;
    out.push({
      id: rows[i].id,
      date: rows[i].date,
      text: rows[i].text,
      sortOrder: rows[i].sortOrder
    });
  }
  out.sort(function (a, b) {
    if (a.date < b.date) return -1;
    if (a.date > b.date) return 1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
  });
  return out;
}

/* ─────────────────────────  신청  ───────────────────────── */

function signup_(params) {
  var name = String(firstParam_(params, ['name', 'Name']) || '').replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, error: '이름을 적어 주세요.' };
  if (name.length > MAX_NAME) return { ok: false, error: '이름은 ' + MAX_NAME + '자 이내로 적어 주세요.' };

  var note = String(firstParam_(params, ['note', 'Note', 'prayer', 'title']) || '').replace(/\s+/g, ' ').trim();
  if (note.length > MAX_NOTE) return { ok: false, error: '기도 제목은 ' + MAX_NOTE + '자 이내로 적어 주세요.' };

  var conf = readConfig_();
  var dates = parseDatesParam_(firstParam_(params, ['dates', 'date', 'Dates', 'Date']));
  if (!dates.length) return { ok: false, error: '합심기도할 날짜를 하나 이상 골라 주세요.' };
  for (var d = 0; d < dates.length; d++) {
    if (!findConfigDate_(conf.dates, dates[d])) {
      return { ok: false, error: '지금 신청할 수 없는 날짜입니다: ' + dates[d] };
    }
  }

  var token = String(firstParam_(params, ['token', 'clientToken', 'ClientToken']) || '').trim().slice(0, MAX_TOKEN);
  if (!token) token = Utilities.getUuid().replace(/-/g, '');

  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(10000)) {
      return { ok: false, error: '요청이 몰리고 있습니다. 잠시 후 다시 시도해 주세요.' };
    }
  } catch (err) {
    return { ok: false, error: '잠시 후 다시 시도해 주세요.' };
  }

  try {
    var sheet = getSignupsSheet_();
    var rows = readSignups_(sheet);

    var added = [];
    var skipped = [];
    var nextRow = sheet.getLastRow() + 1;
    var nowStr = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');

    for (var i = 0; i < dates.length; i++) {
      var date = dates[i];
      if (hasActiveDuplicate_(rows, name, date)) {
        skipped.push(date);
        continue;
      }
      var id = newId_('P');
      sheet.getRange(nextRow, 1, 1, SIGNUP_HEADERS.length).setValues([[
        id, nowStr, date, name, note, token, 'active'
      ]]);
      rows.push({
        rowIndex: nextRow, id: id, createdAt: nowStr, date: date,
        name: name, note: note, clientToken: token, status: 'active'
      });
      nextRow++;
      added.push({ id: id, date: date });
    }

    var updated = publicSignups_(rows);
    var skippedLabels = [];
    for (var s = 0; s < skipped.length; s++) {
      var dd = findConfigDate_(conf.dates, skipped[s]);
      skippedLabels.push(dd ? dd.label : skipped[s]);
    }

    if (!added.length) {
      return {
        ok: false,
        error: '이미 같은 이름으로 신청된 날짜가 있습니다: ' + skippedLabels.join(', '),
        skipped: skipped,
        skippedLabels: skippedLabels,
        signups: updated
      };
    }

    return {
      ok: true,
      added: added,
      skipped: skipped,
      skippedLabels: skippedLabels,
      token: token,
      signups: updated
    };
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}

function hasActiveDuplicate_(rows, name, date) {
  var key = normName_(name);
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].status === 'active' && rows[i].date === date && normName_(rows[i].name) === key) {
      return true;
    }
  }
  return false;
}

/* ─────────────────────────  취소 / 정리  ───────────────────────── */

function cancel_(params) {
  var id = String(firstParam_(params, ['id', 'ID', 'Id']) || '').trim();
  if (!id) return { ok: false, error: '취소할 항목이 지정되지 않았습니다.' };
  var token = String(firstParam_(params, ['token', 'clientToken']) || '').trim();
  var pin = String(firstParam_(params, ['pin', 'PIN']) || '').trim();
  var adminPin = readAdminPin_();
  var isAdmin = !!pin && pin === adminPin;
  if (pin && !isAdmin) return { ok: false, error: '관리자 PIN이 맞지 않습니다.' };

  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(10000)) return { ok: false, error: '요청이 몰리고 있습니다. 잠시 후 다시 시도해 주세요.' };
  } catch (err) {
    return { ok: false, error: '잠시 후 다시 시도해 주세요.' };
  }

  try {
    var sheet = getSignupsSheet_();
    var rows = readSignups_(sheet);
    var target = null;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].id === id) { target = rows[i]; break; }
    }
    if (!target) return { ok: false, error: '신청 항목을 찾을 수 없습니다.' };

    var isOwn = !!token && token === target.clientToken;
    if (!isAdmin && !isOwn) return { ok: false, error: '본인이 신청한 항목만 취소할 수 있습니다.' };

    if (target.status === 'active') {
      sheet.getRange(target.rowIndex, 7).setValue('cancelled');
      target.status = 'cancelled';
    }
    return { ok: true, cancelled: id, admin: isAdmin, signups: publicSignups_(rows) };
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}

function adminPurge_(params) {
  if (!isAdminPin_(params)) return { ok: false, error: '관리자 PIN이 필요합니다.' };

  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(10000)) return { ok: false, error: '요청이 몰리고 있습니다. 잠시 후 다시 시도해 주세요.' };
  } catch (err) {
    return { ok: false, error: '잠시 후 다시 시도해 주세요.' };
  }

  try {
    var sheet = getSignupsSheet_();
    var rows = readSignups_(sheet);
    var removed = 0;
    for (var i = rows.length - 1; i >= 0; i--) {
      if (rows[i].status === 'active') continue;
      sheet.deleteRow(rows[i].rowIndex);
      rows.splice(i, 1);
      removed++;
    }
    return { ok: true, removed: removed, signups: publicSignups_(rows) };
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}

/* ─────────────────────────  설정(Config) 저장  ───────────────────────── */

function saveConfig_(params) {
  if (!isAdminPin_(params)) return { ok: false, error: '관리자 PIN이 필요합니다.' };

  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(10000)) return { ok: false, error: '요청이 몰리고 있습니다. 잠시 후 다시 시도해 주세요.' };
  } catch (err) {
    return { ok: false, error: '잠시 후 다시 시도해 주세요.' };
  }

  try {
    var sheet = getConfigSheet_();
    var conf = readConfig_();

    var textKeys = [
      { param: 'title',       keys: ['title', 'Title'],             max: MAX_TITLE },
      { param: 'subtitle',    keys: ['subtitle', 'Subtitle'],       max: MAX_SUBTITLE },
      { param: 'badge',       keys: ['badge', 'Badge'],             max: MAX_TEXT },
      { param: 'buttonText',  keys: ['buttonText', 'button_text'],  max: MAX_TEXT },
      { param: 'prayerTitle', keys: ['prayerTitle', 'prayer_title'], max: MAX_TEXT }
    ];
    for (var i = 0; i < textKeys.length; i++) {
      var tk = textKeys[i];
      if (!hasParam_(params, tk.keys)) continue;
      var val = String(firstParam_(params, tk.keys) || '').replace(/\s+/g, ' ').trim();
      if (val.length > tk.max) return { ok: false, error: '문구가 너무 깁니다(최대 ' + tk.max + '자): ' + tk.param };
      if (!val) {
        val = DEFAULT_CONFIG[tk.param];
      }
      conf[tk.param] = val;
      setConfigValue_(sheet, tk.param, val);
    }

    if (hasParam_(params, ['dates', 'Dates'])) {
      var rawDates = firstParam_(params, ['dates', 'Dates']);
      var parsed = parseDatesConfig_(rawDates);
      if (!parsed.length) return { ok: false, error: '날짜를 하나 이상 남겨 주세요.' };
      var checkErr = validateDatesForSave_(parsed);
      if (checkErr) return { ok: false, error: checkErr };
      conf.dates = parsed;
      setConfigValue_(sheet, 'dates', JSON.stringify(parsed));
    }

    return {
      ok: true,
      config: {
        title: conf.title, subtitle: conf.subtitle, badge: conf.badge,
        buttonText: conf.buttonText, prayerTitle: conf.prayerTitle
      },
      dates: conf.dates
    };
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}

function validateDatesForSave_(dates) {
  var seen = {};
  for (var i = 0; i < dates.length; i++) {
    var d = dates[i];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return '날짜 형식이 올바르지 않습니다: ' + d.date;
    if (seen[d.date]) return '같은 날짜가 두 번 들어 있습니다: ' + d.date;
    seen[d.date] = true;
    if (!d.label) return '날짜 이름(label)이 비어 있습니다: ' + d.date;
    if (d.label.length > 24) return '날짜 이름이 너무 깁니다(최대 24자): ' + d.label;
    if (d.sublabel.length > 24) return '날짜 부제가 너무 깁니다(최대 24자): ' + d.sublabel;
  }
  return '';
}

/* ─────────────────────────  기도제목(PrayerTopics)  ───────────────────────── */

function saveTopic_(params) {
  if (!isAdminPin_(params)) return { ok: false, error: '관리자 PIN이 필요합니다.' };

  var text = String(firstParam_(params, ['text', 'Text']) || '').replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, error: '기도제목 내용을 적어 주세요.' };
  if (text.length > MAX_TOPIC) return { ok: false, error: '기도제목은 ' + MAX_TOPIC + '자 이내로 적어 주세요.' };

  var conf = readConfig_();
  var date = String(firstParam_(params, ['date', 'Date']) || 'ALL').trim();
  if (/^all$/i.test(date) || date === '') date = 'ALL';
  else date = normDate_(date);
  if (date !== 'ALL' && !findConfigDate_(conf.dates, date)) {
    return { ok: false, error: '기도제목 날짜가 올바르지 않습니다: ' + date };
  }

  var id = String(firstParam_(params, ['id', 'ID', 'Id']) || '').trim();

  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(10000)) return { ok: false, error: '요청이 몰리고 있습니다. 잠시 후 다시 시도해 주세요.' };
  } catch (err) {
    return { ok: false, error: '잠시 후 다시 시도해 주세요.' };
  }

  try {
    var sheet = getPrayerTopicsSheet_();
    var rows = readTopics_(sheet);

    if (id) {
      var target = null;
      for (var i = 0; i < rows.length; i++) { if (rows[i].id === id) { target = rows[i]; break; } }
      if (target) {
        sheet.getRange(target.rowIndex, 2, 1, 3).setValues([[date, text, target.sortOrder]]);
        if (target.status !== 'active') sheet.getRange(target.rowIndex, 5).setValue('active');
        target.date = date; target.text = text; target.status = 'active';
        return { ok: true, topic: { id: target.id, date: date, text: text, sortOrder: target.sortOrder }, prayerTopics: publicTopics_(rows) };
      }
    }

    var maxSort = 0;
    for (var j = 0; j < rows.length; j++) {
      if (rows[j].date === date && rows[j].sortOrder > maxSort) maxSort = rows[j].sortOrder;
    }
    var sortOrder = maxSort + 1;
    var newId = newId_('T');
    var nextRow = sheet.getLastRow() + 1;
    sheet.getRange(nextRow, 1, 1, TOPIC_HEADERS.length).setValues([[newId, date, text, sortOrder, 'active']]);
    rows.push({ rowIndex: nextRow, id: newId, date: date, text: text, sortOrder: sortOrder, status: 'active' });
    return { ok: true, topic: { id: newId, date: date, text: text, sortOrder: sortOrder }, prayerTopics: publicTopics_(rows) };
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}

function deleteTopic_(params) {
  if (!isAdminPin_(params)) return { ok: false, error: '관리자 PIN이 필요합니다.' };
  var id = String(firstParam_(params, ['id', 'ID', 'Id']) || '').trim();
  if (!id) return { ok: false, error: '삭제할 기도제목이 지정되지 않았습니다.' };

  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(10000)) return { ok: false, error: '요청이 몰리고 있습니다. 잠시 후 다시 시도해 주세요.' };
  } catch (err) {
    return { ok: false, error: '잠시 후 다시 시도해 주세요.' };
  }

  try {
    var sheet = getPrayerTopicsSheet_();
    var rows = readTopics_(sheet);
    var target = null;
    for (var i = 0; i < rows.length; i++) { if (rows[i].id === id) { target = rows[i]; break; } }
    if (!target) return { ok: false, error: '기도제목을 찾을 수 없습니다.' };
    sheet.getRange(target.rowIndex, 5).setValue('deleted');
    target.status = 'deleted';
    return { ok: true, deleted: id, prayerTopics: publicTopics_(rows) };
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}

/* ─────────────────────────  설정 읽기  ───────────────────────── */

function readConfig_() {
  var ss = getSs_();
  var sheet = getOrCreateSheet_(ss, CONFIG_SHEET, CONFIG_HEADERS, false);
  var map = {};
  var last = sheet.getLastRow();
  if (last > 1) {
    var rows = sheet.getRange(2, 1, last - 1, 2).getValues();
    for (var i = 0; i < rows.length; i++) {
      var key = String(rows[i][0] || '').trim();
      if (!key) continue;
      map[key] = rows[i][1];
    }
  }

  var conf = {};
  var keys = ['title', 'subtitle', 'badge', 'buttonText', 'prayerTitle'];
  for (var k = 0; k < keys.length; k++) {
    var name = keys[k];
    var v = String(map[name] === undefined || map[name] === null ? '' : map[name]).replace(/\s+/g, ' ').trim();
    if (!v) {
      v = DEFAULT_CONFIG[name];
      setConfigValue_(sheet, name, v);
    }
    conf[name] = v;
  }

  var rawDates = map['dates'];
  var dates = parseDatesConfig_(rawDates);
  if (!dates.length) {
    dates = DEFAULT_DATES.slice();
    setConfigValue_(sheet, 'dates', JSON.stringify(dates));
  }
  conf.dates = dates;
  return conf;
}

/** dates 값을 배열 [{date,label,sublabel}] 로 바꾼다. JSON 배열 또는 줄/세미콜론으로 나눈 `date|label|sublabel` 모두 허용. */
function parseDatesConfig_(raw) {
  var list = [];
  if (raw === undefined || raw === null || raw === '') return list;

  if (Object.prototype.toString.call(raw) === '[object Array]') {
    list = raw;
  } else {
    var s = String(raw).trim();
    if (!s) return list;
    if (s.charAt(0) === '[') {
      try {
        var arr = JSON.parse(s);
        if (Object.prototype.toString.call(arr) === '[object Array]') list = arr;
      } catch (err) { list = []; }
    }
    if (!list.length) {
      var parts = s.split(/[\n;]+/);
      for (var i = 0; i < parts.length; i++) {
        var p = String(parts[i]).trim();
        if (!p) continue;
        var seg = p.split('|');
        list.push({ date: seg[0], label: seg[1], sublabel: seg[2] });
      }
    }
  }

  var out = [];
  var seen = {};
  for (var j = 0; j < list.length; j++) {
    var item = list[j];
    var date, label, sublabel;
    if (typeof item === 'string') {
      var segs = item.split('|');
      date = segs[0]; label = segs[1]; sublabel = segs[2];
    } else if (item && typeof item === 'object') {
      date = item.date; label = item.label; sublabel = item.sublabel || item.sub || item.subLabel;
    } else {
      continue;
    }
    date = normDate_(date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || seen[date]) continue;
    seen[date] = true;
    label = String(label === undefined || label === null ? '' : label).trim();
    if (!label) label = shortDateLabel_(date);
    sublabel = String(sublabel === undefined || sublabel === null ? '' : sublabel).trim();
    out.push({ date: date, label: label, sublabel: sublabel });
  }
  out.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
  return out;
}

function shortDateLabel_(date) {
  var p = String(date).split('-');
  if (p.length === 3) return Number(p[1]) + '/' + Number(p[2]);
  return date;
}

function setConfigValue_(sheet, key, value) {
  var last = sheet.getLastRow();
  if (last > 1) {
    var keys = sheet.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0] || '').trim() === key) {
        sheet.getRange(i + 2, 2).setNumberFormat('@').setValue(value);
        return;
      }
    }
  }
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, 2).setNumberFormat('@').setValues([[key, value]]);
}

/* ─────────────────────────  시트  ───────────────────────── */

function getSs_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('스프레드시트에 연결된 스크립트가 아닙니다.');
  return ss;
}

function getOrCreateSheet_(ss, name, headers, first) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    var all = ss.getSheets();
    var blank = null;
    for (var i = 0; i < all.length; i++) {
      var s = all[i];
      if (s.getName() === 'Sheet1' && s.getLastRow() === 0 && s.getLastColumn() <= 1) { blank = s; break; }
    }
    if (first && blank) {
      blank.setName(name);
      sheet = blank;
    } else {
      sheet = ss.insertSheet(name);
    }
  }

  if (headers && headers.length) {
    var same = true;
    if (sheet.getLastRow() === 0) {
      same = false;
    } else {
      var cur = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
      for (var j = 0; j < headers.length; j++) {
        if (String(cur[j] || '').trim() !== headers[j]) { same = false; break; }
      }
    }
    if (!same) sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    if (sheet.getFrozenRows() < 1) sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sheet;
}

function getConfigSheet_() {
  var ss = getSs_();
  var sheet = getOrCreateSheet_(ss, CONFIG_SHEET, CONFIG_HEADERS, false);
  var maxRows = sheet.getMaxRows();
  if (maxRows > 1) sheet.getRange(2, 1, maxRows - 1, 2).setNumberFormat('@');
  sheet.setColumnWidth(1, 140);
  sheet.setColumnWidth(2, 520);
  return sheet;
}

function getPrayerTopicsSheet_() {
  var ss = getSs_();
  var sheet = getOrCreateSheet_(ss, TOPICS_SHEET, TOPIC_HEADERS, false);
  var maxRows = sheet.getMaxRows();
  if (maxRows > 1) {
    sheet.getRange(2, 1, maxRows - 1, TOPIC_HEADERS.length).setNumberFormat('@');
  }
  sheet.setColumnWidth(1, 120);
  sheet.setColumnWidth(2, 100);
  sheet.setColumnWidth(3, 420);
  sheet.setColumnWidth(4, 80);
  sheet.setColumnWidth(5, 80);
  return sheet;
}

function getSignupsSheet_() {
  var ss = getSs_();
  var sheet = getOrCreateSheet_(ss, SIGNUPS_SHEET, SIGNUP_HEADERS, true);
  var maxRows = sheet.getMaxRows();
  if (maxRows > 1) {
    sheet.getRange(2, 1, maxRows - 1, SIGNUP_HEADERS.length).setNumberFormat('@');
  }
  sheet.setColumnWidth(1, 120);
  sheet.setColumnWidth(2, 150);
  sheet.setColumnWidth(3, 100);
  sheet.setColumnWidth(4, 120);
  sheet.setColumnWidth(5, 280);
  sheet.setColumnWidth(6, 160);
  sheet.setColumnWidth(7, 90);
  return sheet;
}

function readTopics_(sheet) {
  var out = [];
  var last = sheet.getLastRow();
  if (last < 2) return out;
  var values = sheet.getRange(2, 1, last - 1, TOPIC_HEADERS.length).getValues();
  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var id = String(row[0] || '').trim();
    if (!id) continue;
    var rawDate = String(row[1] || '').trim();
    var date = (!rawDate || /^all$/i.test(rawDate)) ? 'ALL' : normDate_(row[1]);
    var sortOrder = Number(row[3]);
    if (isNaN(sortOrder)) sortOrder = 0;
    out.push({
      rowIndex: i + 2,
      id: id,
      date: date,
      text: String(row[2] || '').trim(),
      sortOrder: sortOrder,
      status: String(row[4] || 'active').trim().toLowerCase() || 'active'
    });
  }
  return out;
}

function readSignups_(sheet) {
  var out = [];
  var last = sheet.getLastRow();
  if (last < 2) return out;
  var values = sheet.getRange(2, 1, last - 1, SIGNUP_HEADERS.length).getValues();
  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var id = String(row[0] || '').trim();
    if (!id) continue;
    out.push({
      rowIndex: i + 2,
      id: id,
      createdAt: (row[1] instanceof Date)
        ? Utilities.formatDate(row[1], TZ, 'yyyy-MM-dd HH:mm:ss')
        : String(row[1] || '').trim(),
      date: normDate_(row[2]),
      name: String(row[3] || '').trim(),
      note: String(row[4] || '').trim(),
      clientToken: String(row[5] || '').trim(),
      status: String(row[6] || 'active').trim().toLowerCase() || 'active'
    });
  }
  return out;
}

function readAdminPin_() {
  var ss = getSs_();
  var sheet = getOrCreateSheet_(ss, SETTINGS_SHEET, SETTINGS_HEADERS, false);
  var last = sheet.getLastRow();
  if (last > 1) {
    var rows = sheet.getRange(2, 1, last - 1, 2).getValues();
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i][0] || '').trim() === 'admin_pin') {
        var v = String(rows[i][1] || '').trim();
        if (v) return v;
      }
    }
  }
  sheet.appendRow(['admin_pin', DEFAULT_ADMIN_PIN]);
  return DEFAULT_ADMIN_PIN;
}

function isAdminPin_(params) {
  var pin = String(firstParam_(params, ['pin', 'PIN']) || '').trim();
  return !!pin && pin === readAdminPin_();
}

/* ─────────────────────────  작은 도우미  ───────────────────────── */

function hasParam_(params, keys) {
  for (var i = 0; i < keys.length; i++) {
    if (params[keys[i]] !== undefined && params[keys[i]] !== null) return true;
  }
  return false;
}

function firstParam_(params, keys) {
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (params[k] !== undefined && params[k] !== null && params[k] !== '') return params[k];
  }
  return '';
}

function parseDatesParam_(raw) {
  var out = [];
  if (raw === undefined || raw === null) return out;
  var list = [];
  if (Object.prototype.toString.call(raw) === '[object Array]') {
    list = raw;
  } else {
    list = String(raw).split(/[,\s]+/);
  }
  for (var i = 0; i < list.length; i++) {
    var d = normDate_(list[i]);
    if (!d) continue;
    var ok = false;
    for (var j = 0; j < out.length; j++) { if (out[j] === d) { ok = true; break; } }
    if (!ok) out.push(d);
  }
  out.sort();
  return out;
}

function findConfigDate_(dates, date) {
  for (var i = 0; i < dates.length; i++) {
    if (dates[i].date === date) return dates[i];
  }
  return null;
}

function normDate_(v) {
  if (v === undefined || v === null) return '';
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) {
    return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  }
  var s = String(v).trim();
  var m = s.match(/(\d{4})\s*[-\/.년]\s*(\d{1,2})\s*[-\/.월]\s*(\d{1,2})/);
  if (m) {
    var mm = ('0' + m[2]).slice(-2);
    var dd = ('0' + m[3]).slice(-2);
    return m[1] + '-' + mm + '-' + dd;
  }
  return s.slice(0, 10);
}

function normName_(name) {
  return String(name || '').replace(/\s+/g, '').toLowerCase();
}

function newId_(prefix) {
  return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 10);
}

function errText_(err) {
  if (!err) return '알 수 없는 오류';
  return String(err.message || err);
}

/* ─────────────────────────  관리용  ───────────────────────── */

/** 에디터에서 직접 실행: 탭·헤더·기본 설정·씨앗 기도제목을 만들고 요약을 로그에 남긴다. */
function setup() {
  var pin = readAdminPin_();
  var conf = readConfig_();
  var signupsSheet = getSignupsSheet_();
  var topicsSheet = getPrayerTopicsSheet_();

  var seeded = 0;
  if (topicsSheet.getLastRow() < 2) {
    var now = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
    var rows = [];
    for (var i = 0; i < DEFAULT_TOPICS.length; i++) {
      rows.push([newId_('T'), DEFAULT_TOPICS[i].date, DEFAULT_TOPICS[i].text, i + 1, 'active']);
    }
    if (rows.length) {
      topicsSheet.getRange(2, 1, rows.length, TOPIC_HEADERS.length).setValues(rows);
      seeded = rows.length;
    }
  }

  var ss = getSs_();
  var info = {
    spreadsheet: ss.getUrl(),
    spreadsheetId: ss.getId(),
    config: conf,
    adminPin: pin,
    topics: readTopics_(topicsSheet).length,
    seededTopics: seeded,
    signups: readSignups_(signupsSheet).length
  };
  Logger.log(JSON.stringify(info, null, 2));
  return info;
}

/** 신청 데이터 전체를 지운다(테스트 정리용). 헤더는 유지. */
function clearSignups() {
  var sheet = getSignupsSheet_();
  var last = sheet.getLastRow();
  if (last > 1) sheet.deleteRows(2, last - 1);
  return { ok: true };
}
