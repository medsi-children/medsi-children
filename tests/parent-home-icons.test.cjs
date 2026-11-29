const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
test('parent home keeps exactly its five existing actions with decorative outline SVGs', () => {
  const home = read('index.html').split('<section id="screenChoose"')[1].split('</section>')[0];
  const expected = [['btnChat','Чат с воспитателями'],['btnMorning','Утренний отчёт'],['btnEvening','Вечерний отчёт'],['btnPsychology','Психотерапия'],['btnSchedule','Режим дня']];
  assert.equal((home.match(/class="parent-card-icon"/g)||[]).length, expected.length);
  assert.deepEqual([...home.matchAll(/<button id="([^"]+)"[^>]*class="btn menu-card/g)].map(m=>m[1]),expected.map(x=>x[0]));
  for (const [id,label] of expected) {
    const card = home.split('id="'+id+'"')[1].split('</button>')[0];
    assert.ok(card.includes('class="parent-card-icon"'));
    assert.ok(card.includes('stroke="currentColor" stroke-width="1.8"'));
    assert.ok(card.includes('aria-hidden="true"'));
    assert.ok(card.includes('</svg>'+label+'</span>'));
  }
  for (const id of ['newMsgBanner','morningReportBadge','eveningReportBadge','psychologyReportBadge']) assert.ok(home.includes('id="'+id+'"'));
  const css = read('parents/home-card-concept-v4.css');
  assert.ok(css.includes('#screenChoose .menu-actions .parent-card-icon'));
  assert.ok(css.includes('width:18px;height:18px'));
});
