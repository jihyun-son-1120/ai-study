const MEAL_API = "https://open.neis.go.kr/hub/mealServiceDietInfo";
const SCHOOL = {
  name: "일산초등학교",
  officeCode: "J10",
  schoolCode: "7621086",
};
const MEAL_TYPES = { 1: "조식", 2: "중식", 3: "석식" };
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

const $ = (id) => document.getElementById(id);
const cache = new Map();

function toInputValue(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseInputDate(value) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function formatDateInfo(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return {
    display: `${y}년 ${m}월 ${d}일 (${WEEKDAYS[date.getDay()]})`,
    ymd: `${y}${m}${d}`,
    input: `${y}-${m}-${d}`,
  };
}

function isToday(date) {
  const t = new Date();
  return (
    date.getFullYear() === t.getFullYear() &&
    date.getMonth() === t.getMonth() &&
    date.getDate() === t.getDate()
  );
}

function buildUrl(query, pIndex = 1) {
  const url = new URL(MEAL_API);
  url.searchParams.set("ATPT_OFCDC_SC_CODE", SCHOOL.officeCode);
  url.searchParams.set("SD_SCHUL_CODE", SCHOOL.schoolCode);
  url.searchParams.set("Type", "json");
  url.searchParams.set("pIndex", String(pIndex));
  url.searchParams.set("pSize", "100");

  if (query.fromYmd && query.toYmd) {
    url.searchParams.set("MLSV_FROM_YMD", query.fromYmd);
    url.searchParams.set("MLSV_TO_YMD", query.toYmd);
  } else if (query.mlsvYmd) {
    url.searchParams.set("MLSV_YMD", query.mlsvYmd);
  }

  return url.toString();
}

function fetchJsonp(url) {
  return new Promise((resolve, reject) => {
    const cb = `neis_${Date.now()}`;
    const script = document.createElement("script");
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("요청 시간이 초과되었습니다."));
    }, 12000);

    function cleanup() {
      clearTimeout(timer);
      delete window[cb];
      script.remove();
    }

    window[cb] = (data) => {
      cleanup();
      resolve(data);
    };
    script.onerror = () => {
      cleanup();
      reject(new Error("API 연결에 실패했습니다."));
    };
    script.src = `${url}&callback=${cb}`;
    document.head.appendChild(script);
  });
}

async function requestData(query, pIndex) {
  const url = buildUrl(query, pIndex);
  try {
    const res = await fetch(url);
    if (res.ok) return res.json();
  } catch {
    /* CORS → JSONP */
  }
  return fetchJsonp(url);
}

function getApiResult(data) {
  const head = data?.mealServiceDietInfo?.[0]?.head;
  if (!head) return null;
  return head.find((h) => h.RESULT)?.RESULT ?? null;
}

function getTotalCount(data) {
  const head = data?.mealServiceDietInfo?.[0]?.head;
  const item = head?.find((h) => h.list_total_count !== undefined);
  return item ? Number(item.list_total_count) : 0;
}

function parseRows(data) {
  const result = getApiResult(data);
  if (result?.CODE && !["INFO-000", "INFO-200"].includes(result.CODE)) {
    throw new Error(result.MESSAGE || "API 오류");
  }

  const rows = data?.mealServiceDietInfo?.[1]?.row;
  if (!rows) return [];
  return Array.isArray(rows) ? rows : [rows];
}

async function fetchAllPages(query) {
  let all = [];
  let pIndex = 1;
  let total = 0;

  do {
    const data = await requestData(query, pIndex);
    if (pIndex === 1) total = getTotalCount(data);

    const rows = parseRows(data);
    if (!rows.length) break;

    all = all.concat(rows);
    pIndex += 1;
  } while (total > 0 && all.length < total);

  return all;
}

async function fetchMealsForDate(ymd, force = false) {
  const key = `day_${ymd}`;
  if (!force && cache.has(key)) return cache.get(key);

  let rows = await fetchAllPages({ fromYmd: ymd, toYmd: ymd });

  if (!rows.length) {
    rows = await fetchAllPages({ mlsvYmd: ymd });
  }

  if (!rows.length) {
    const ym = ymd.slice(0, 6);
    const monthRows = await fetchAllPages({ mlsvYmd: ym });
    rows = monthRows.filter((r) => String(r.MLSV_YMD) === ymd);
  }

  if (rows[0]?.SCHUL_NM) {
    SCHOOL.name = rows[0].SCHUL_NM;
  }

  cache.set(key, rows);
  return rows;
}

function escapeHtml(text) {
  const el = document.createElement("div");
  el.textContent = text;
  return el.innerHTML;
}

function parseDishes(raw) {
  if (!raw) return [];
  return raw.split("<br/>").map((s) => s.trim()).filter(Boolean);
}

function showLoading(on) {
  $("loading").hidden = !on;
  $("meals").hidden = on;
  $("error").hidden = true;
}

function showError(msg) {
  $("errorText").textContent = msg;
  $("error").hidden = false;
  $("loading").hidden = true;
  $("meals").hidden = true;
}

function renderMeals(rows, label) {
  const box = $("meals");
  box.innerHTML = "";

  if (!rows.length) {
    box.innerHTML = `<div class="empty"><p>${escapeHtml(label)} 급식이 없습니다.</p><p><small>주말·방학·휴일일 수 있어요.</small></p></div>`;
    box.hidden = false;
    return;
  }

  rows
    .sort((a, b) => Number(a.MMEAL_SC_CODE) - Number(b.MMEAL_SC_CODE))
    .forEach((meal) => {
      const type = MEAL_TYPES[meal.MMEAL_SC_CODE] || meal.MMEAL_SC_NM || "급식";
      const dishes = parseDishes(meal.DDISH_NM);
      const cal = meal.CAL_INFO || "";

      const el = document.createElement("article");
      el.className = "meal";
      el.innerHTML = `
        <div class="meal-head">
          <span class="meal-type">${escapeHtml(type)}</span>
          ${cal ? `<span class="meal-kcal">${escapeHtml(cal)}</span>` : ""}
        </div>
        <ul class="meal-list">
          ${dishes.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}
        </ul>`;
      box.appendChild(el);
    });

  box.hidden = false;
}

function updateHeader(date) {
  const info = formatDateInfo(date);
  $("displayDate").textContent = info.display;
  $("menuTitle").textContent = isToday(date) ? "오늘 메뉴" : "메뉴";
  $("schoolName").textContent = SCHOOL.name;
  if ($("datePicker") && $("datePicker").value !== info.input) {
    $("datePicker").value = info.input;
  }
  return info;
}

function getSelectedDate() {
  const v = $("datePicker")?.value;
  return v ? parseInputDate(v) : new Date();
}

async function loadMeals(force = false) {
  showLoading(true);
  const date = getSelectedDate();
  const info = updateHeader(date);
  const label = isToday(date) ? "오늘" : info.display;

  try {
    const rows = await fetchMealsForDate(info.ymd, force);
    showLoading(false);
    renderMeals(rows, label);
  } catch (e) {
    showError(
      (e.message || "급식을 불러오지 못했습니다.") +
        " Live Server로 열어 주세요."
    );
  }
}

function init() {
  $("datePicker").value = toInputValue(new Date());
  $("datePicker").addEventListener("change", () => loadMeals());
  $("todayBtn").addEventListener("click", () => {
    $("datePicker").value = toInputValue(new Date());
    loadMeals();
  });
  $("refreshBtn").addEventListener("click", () => loadMeals(true));
  loadMeals();
}

document.addEventListener("DOMContentLoaded", init);
