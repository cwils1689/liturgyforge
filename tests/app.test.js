// Tests for small helpers in index.html — run with:  node tests/app.test.js
// Each function is lifted out of the page by name and run on its own, so
// only self-contained helpers (no DOM, no app state) belong here.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function source(name){
  const start = html.indexOf('function ' + name + '(');
  if(start < 0) throw new Error('index.html has no function ' + name);
  let depth = 0;
  for(let i = html.indexOf('{', start); i < html.length; i++){
    if(html[i] === '{') depth++;
    else if(html[i] === '}' && --depth === 0) return html.slice(start, i + 1);
  }
  throw new Error('could not read function ' + name);
}
const ctx = { Date, String, Number, isNaN };
vm.createContext(ctx);
['addDays', 'localDateISO', 'sundayOnOrAfter', 'addDaysISO', 'parseImportDate', 'escapeAttr', 'jsArgAttr',
 'computeEaster', 'daysBetween', 'sundayOnOrBefore', 'closestSunday', 'adventSunday', 'isHymnScheduleKey',
 'churchYearKey', 'planNextYear', 'nextYearCarriesByDefault']
  .forEach(name => vm.runInContext(source(name), ctx));

let passed = 0, failed = 0;
function check(name, cond, detail){
  if(cond){ passed++; } else { failed++; console.log('FAIL ' + name + (detail !== undefined ? '\n     ' + JSON.stringify(detail) : '')); }
}
const inZone = (tz, fn) => { const old = process.env.TZ; process.env.TZ = tz; try{ return fn(); } finally { process.env.TZ = old; } };

// ---- dates are the local calendar date, not UTC ----
inZone('America/New_York', () => {
  const sundayEvening = new Date(2026, 9, 18, 21, 30); // 9:30pm Sunday, already Monday in UTC
  check('dates: a Sunday evening is still Sunday', ctx.localDateISO(sundayEvening) === '2026-10-18', ctx.localDateISO(sundayEvening));
  const sat = new Date(2026, 9, 17, 22, 0);
  check('dates: next Sunday from a Saturday night', ctx.localDateISO(ctx.sundayOnOrAfter(ctx.addDays(sat, 1))) === '2026-10-18');
});
inZone('Europe/Berlin', () => {
  check('dates: adding days east of UTC', ctx.addDaysISO('2026-10-18', 7) === '2026-10-25', ctx.addDaysISO('2026-10-18', 7));
  check('dates: imported "Oct 18, 2026" east of UTC', ctx.parseImportDate('Oct 18, 2026') === '2026-10-18', ctx.parseImportDate('Oct 18, 2026'));
});
check('dates: imported 10/18/2026', ctx.parseImportDate('10/18/2026') === '2026-10-18');
check('dates: imported 2026-10-18', ctx.parseImportDate('2026-10-18') === '2026-10-18');

// ---- names in inline handlers ----
// What the browser does: decode the attribute, then read the JS string.
const decodeAttr = s => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const roundTrip = v => vm.runInNewContext("'" + decodeAttr(ctx.jsArgAttr(v)) + "'");
["O'Brien", 'back\\slash', 'say "hi"', 'a &#39; b', "x');alert(1);//", 'two\nlines', ''].forEach(v => {
  check('handler names: ' + JSON.stringify(v) + ' comes through unchanged', roundTrip(v) === v, roundTrip(v));
});
check('handler names: never closes the attribute', !ctx.jsArgAttr('a"b').includes('"'));

// ---- release version is the same everywhere ----
// sync.js is loaded as sync.js?v=<version>, so a new index.html never runs with
// a browser's older copy of it. All three must change together on a release.
const appVersion = (html.match(/const APP_VERSION = '([^']+)'/) || [])[1];
const liveVersion = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'version.json'), 'utf8')).version;
const syncVersion = (html.match(/<script src="sync\.js\?v=([^"]+)"><\/script>/) || [])[1];
check('version: version.json matches APP_VERSION', liveVersion === appVersion, { appVersion, liveVersion });
check('version: sync.js is loaded with the release version', syncVersion === appVersion, { appVersion, syncVersion });

// ---- Plan Next Year: each service moves to the same day of the church year ----
const RCL_DATA = JSON.parse(html.match(/const RCL_DATA = (\{.*\});/)[1]);
const sundays2026 = Object.keys(RCL_DATA).filter(d => d.startsWith('2026-') && new Date(d + 'T12:00').getDay() === 0);
const all2026 = {};
sundays2026.forEach(d => { all2026[d] = { scripture: 'ref ' + d }; });
const yearPlan = ctx.planNextYear(all2026, 2026, ['scripture']);
const movedTo = {};
Object.entries(yearPlan.rows).forEach(([to, e]) => { if(e.scripture) movedTo[e.scripture.slice(4)] = to; });
sundays2026.forEach(from => {
  const to = movedTo[from];
  if(!to || !RCL_DATA[to]) return;
  check('next year: ' + RCL_DATA[from].name + ' stays ' + RCL_DATA[from].name, RCL_DATA[to].name === RCL_DATA[from].name, { from, to, toName: RCL_DATA[to].name });
});
[['2026-01-04', '2027-01-03'], ['2026-01-11', '2027-01-10'], ['2026-02-15', '2027-02-07'], ['2026-03-08', '2027-02-28'],
 ['2026-04-05', '2027-03-28'], ['2026-05-31', '2027-05-23'], ['2026-10-25', '2027-10-24'], ['2026-11-22', '2027-11-21'],
 ['2026-11-29', '2027-11-28'], ['2026-12-20', '2027-12-19'], ['2026-12-27', '2027-12-26']].forEach(([from, to]) => {
  check('next year: ' + from + ' goes to ' + to, movedTo[from] === to, movedTo[from]);
});
check('next year: 5th Sunday after the Epiphany has no 2027 match', JSON.stringify(yearPlan.unplaced) === '["2026-02-08"]', yearPlan.unplaced);
check('next year: every 2027 Sunday has a row', Object.keys(yearPlan.rows).filter(d => new Date(d + 'T12:00').getDay() === 0).length === 52);
check('next year: Proper 4 (no 2026 match) is an empty row', JSON.stringify(yearPlan.rows['2027-05-30']) === '{}', yearPlan.rows['2027-05-30']);
const weekdays = ctx.planNextYear({ '2026-02-18': { a: 'ash' }, '2026-04-03': { a: 'good friday' }, '2026-05-14': { a: 'ascension' }, '2026-12-25': { a: 'christmas' }, '2026-07-01': { a: 'july 1' } }, 2026, ['a']);
const weekdayTo = {};
Object.entries(weekdays.rows).forEach(([to, e]) => { if(e.a) weekdayTo[e.a] = to; });
check('next year: holy days move with Easter, fixed days stay put',
  weekdayTo['ash'] === '2027-02-10' && weekdayTo['good friday'] === '2027-03-26' && weekdayTo['ascension'] === '2027-05-06' && weekdayTo['christmas'] === '2027-12-25' && weekdayTo['july 1'] === '2027-07-01', weekdayTo);
const carried = ctx.planNextYear({ '2026-03-08': { scripture: 'Ps 95', hymn1: '1 - Hymn', notes: 'x' } }, 2026, ['scripture']);
check('next year: only chosen columns are carried', JSON.stringify(carried.rows['2027-02-28']) === '{"scripture":"Ps 95"}', carried.rows['2027-02-28']);
const defaults = [
  { key: 'scripture', label: 'Scripture' }, { key: 'collect', label: 'Collect' }, { key: 'hymn5', label: 'Hymn 5 (Offering)' },
  { key: 'lectionaryReader', label: 'Lectionary Reader', kind: 'minister' }, { key: 'sermonText', label: 'Sermon Text' },
  { key: 'prayerVerse', label: 'Prayer Verse' }, { key: 'benediction', label: 'Benediction' }, { key: 'custom_ot', label: 'Lectionary OT' },
].map(c => c.key + ':' + ctx.nextYearCarriesByDefault(c)).join(' ');
check('next year: default carry choices', defaults === 'scripture:true collect:false hymn5:false lectionaryReader:false sermonText:false prayerVerse:true benediction:true custom_ot:false', defaults);

// ---- lectionary data: every Sunday has readings and a collect ----
const BCP_DATA = JSON.parse(html.match(/const BCP_DATA = (\{.*\});/)[1]);
const BCP_DATA_TRADITIONAL = JSON.parse(html.match(/const BCP_DATA_TRADITIONAL = (\{.*\});/)[1]);
vm.runInContext(html.match(/const BCP_EPIPHANY_PROPERS = .*;/)[0].replace('const ', 'var '), ctx);
Object.assign(ctx, { BCP_DATA, BCP_DATA_TRADITIONAL });
['bcpCollectName', 'bcpOptionsFor', 'bcpTraditionalOptionsFor'].forEach(name => vm.runInContext(source(name), ctx));
const noReadings = [], noCollect = [];
for(let d = '2025-11-30'; d <= '2028-11-26'; d = ctx.addDaysISO(d, 7)){
  const entry = RCL_DATA[d];
  if(!entry || !entry.gospel){ noReadings.push(d); continue; }
  if(!ctx.bcpOptionsFor(entry) || !ctx.bcpTraditionalOptionsFor(entry)) noCollect.push(d + ' ' + entry.name);
}
check('lectionary: every Sunday from Advent 2025 to Reign of Christ 2028 has readings', !noReadings.length, noReadings);
check('lectionary: every Sunday has a collect', !noCollect.length, noCollect);
check('lectionary: Christmas 2027 has readings and a collect', RCL_DATA['2027-12-25'] && !!ctx.bcpOptionsFor(RCL_DATA['2027-12-25']));

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
