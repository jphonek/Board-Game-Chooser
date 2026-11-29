import React, { useCallback, useEffect, useState } from "react";
import InputView from "./views/InputView";
import LibraryView from "./views/LibraryView";
import ResultsView from "./views/ResultsView";
import { SHEET_ID, formatSheetDate, sendSheetWrite, sheetDateValuesMatch } from "./sheets";

const LOCAL_KEY = "bgchooser_v1";
const DEFAULT_OPTIONS = [
  "Gamers",
  "Family",
  "Kids",
  "Campaign",
  "Party",
  "Cooperative",
  "Nolan",
  "Reid",
  "Steph",
];
function loadState(){
  try{
    const raw = localStorage.getItem(LOCAL_KEY);
    const defaultState = { games: [], audienceOptions: DEFAULT_OPTIONS, settings: { sortPreference: "Random", showPlayTime:true, adsRemoved:false }, sheetApiKey: "AIzaSyD5RrxHt_pW7T15tN1L60eMxLv5EOHO9LQ" };
    if(!raw) return defaultState;
    const parsed = JSON.parse(raw);
    // Enforce fixed audience options (not user-editable)
    parsed.audienceOptions = DEFAULT_OPTIONS;
    // Default the sheet API key if not already set in stored state
    parsed.sheetApiKey = parsed.sheetApiKey || defaultState.sheetApiKey;
    return parsed;
  }catch(e){ return { games: [], audienceOptions: DEFAULT_OPTIONS, settings: { sortPreference: "Random", showPlayTime:true, adsRemoved:false }, sheetApiKey: "AIzaSyD5RrxHt_pW7T15tN1L60eMxLv5EOHO9LQ" }; }
}
function saveState(state){ localStorage.setItem(LOCAL_KEY, JSON.stringify(state)); }

export default function App(){
  const [state, setState] = useState(()=>loadState());
  useEffect(()=> saveState(state), [state]);

  const refreshSheet = useCallback(async () => {
    const apiKey = state.sheetApiKey;
    if (!apiKey) throw new Error("Google Sheets API key is not configured.");

    const metaRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties.title&key=${apiKey}`
    );
    if (!metaRes.ok) throw new Error("Failed to fetch sheet metadata.");
    const meta = await metaRes.json();
    const title = meta.sheets?.[0]?.properties?.title;
    if (!title) throw new Error("No sheet title found.");

    const range = encodeURIComponent(`${title}!A:Z`);
    const valuesRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${range}?key=${apiKey}`
    );
    if (!valuesRes.ok) throw new Error("Failed to fetch sheet values.");
    const valuesJson = await valuesRes.json();
    const rows = valuesJson.values || [];
    if (rows.length < 1) throw new Error("The spreadsheet has no header row.");

    const headers = rows[0].map((h) => String(h).trim().toLowerCase());
    const dataRows = rows.slice(1);
    const parsed = dataRows.map((cols, rowIndex) => {
          const obj = {};
          headers.forEach((h, i) => {
            obj[h] = cols[i] ?? "";
          });

          const name = obj.name || obj.title || obj.objectname || obj["game"] || "";
          const min = parseInt(obj.minplaytime || obj.min || obj["min play time"] || "") || 0;
          const max = parseInt(obj.maxplaytime || obj.max || obj["max play time"] || "") || 0;
          const total = [String(obj.totaltime || obj["total time"] || "").toLowerCase()].some(v => ["true","1","x","yes","y"].includes(v));
          const timeByPlayerFlag = [String(obj["time by player"] || obj["time_by_player"] || obj["timebyplayer"] || "").toLowerCase()].some(v => ["true","1","x","yes","y"].includes(v));
          // parse last-played date columns (if present)
          const parseDateVal = (v) => {
            if (v == null || v === "") return null;
            const t = Date.parse(String(v));
            return Number.isNaN(t) ? null : t;
          };
          const lastPlayedGuysRaw = obj["last played guys"] ?? obj["last_played_guys"] ?? obj["lastplayedguys"] ?? obj["last played - guys"] ?? "";
          const lastPlayedFamilyRaw = obj["last played family"] ?? obj["last_played_family"] ?? obj["lastplayedfamily"] ?? obj["last played - family"] ?? "";
          const lastPlayedGuys = parseDateVal(lastPlayedGuysRaw);
          const lastPlayedFamily = parseDateVal(lastPlayedFamilyRaw);
          // Determine playerCounts:
          // 1) If a combined field exists (playercounts or players), parse it (comma-separated)
          // 2) Otherwise, detect header columns that are numeric (e.g. "2", "3", "4") and treat truthy values (TRUE/1/X) as support for that player count
          let playerCounts = [];
          if (obj.playercounts || obj.players) {
            playerCounts = (obj.playercounts || obj.players || "").toString().split(/[,;]+/).map(x=>parseInt(x)).filter(Boolean);
          } else {
            // headers from outer scope — we need to find numeric header columns
            // `headers` is available in the outer scope; find indices where header is a number
            const numericCols = headers
              .map((h, idx) => ({ h, idx }))
              // accept numeric headers like "2", "3", and "7+" (map to 7)
              .filter(({ h }) => /^\d+\+?$/.test(String(h || "").trim()))
              .map(({ idx }) => idx);
            if (numericCols.length) {
              numericCols.forEach((ci) => {
                const val = cols[ci];
                if (val != null) {
                  const s = String(val).trim().toLowerCase();
                  if (s === "true" || s === "1" || s === "x") {
                    const n = parseInt(headers[ci]);
                    if (!Number.isNaN(n)) playerCounts.push(n);
                  }
                }
              });
            }
          }
          // Determine audience options:
          // 1) If a combined field exists (playeroptions, "player options", audience), parse it
          // 2) Otherwise detect columns whose headers match DEFAULT_OPTIONS and treat truthy cells as inclusion
          let options = (obj.playeroptions || obj["player options"] || obj.audience || "")
            .toString()
            .split(/[,;]+/)
            .map((x) => x.trim())
            .filter(Boolean);
          if (!options.length) {
            const headerMap = DEFAULT_OPTIONS.reduce((m, o) => { m[o.toLowerCase()] = o; return m; }, {});
            headers.forEach((h, idx) => {
              const lower = String(h || "").trim().toLowerCase();
              const canonical = headerMap[lower];
              if (canonical) {
                const val = cols[idx];
                if (val != null) {
                  const s = String(val).trim().toLowerCase();
                  if (["true", "1", "x", "yes", "y"].includes(s)) options.push(canonical);
                }
              }
            });
          }
          // dedupe and keep canonical casing from DEFAULT_OPTIONS
          options = [...new Set(options.map(o => {
            const lower = String(o||"").trim().toLowerCase();
            return DEFAULT_OPTIONS.find(d => d.toLowerCase() === lower) || o;
          }))];

          return {
            id: crypto.randomUUID(),
            sheetRowIndex: rowIndex,
            name,
            minPlayTime: min,
            maxPlayTime: max,
            TotalTime: total,
            timeByPlayer: timeByPlayerFlag,
            lastPlayedGuys,
            lastPlayedFamily,
            playerCounts: playerCounts.length ? playerCounts : [2],
            audienceOptions: options,
          };
        }).filter(g => g.name);

    setState((s) => ({
      ...s,
      games: parsed,
      sheetValues: rows,
      sheetHeaders: headers,
      sheetLastSync: Date.now(),
      sheetLoadError: null,
    }));
    return rows;
  }, [state.sheetApiKey]);

  const logPlay = useCallback(async (game, group) => {
    const dateField = group === "Guys" ? "lastPlayedGuys" : "lastPlayedFamily";
    const dateHeader = group === "Guys" ? "lastplayedguys" : "lastplayedfamily";
    const headers = state.sheetValues?.[0] || [];
    const columnIndex = headers.findIndex((header) =>
      String(header).trim().toLowerCase().replace(/[\s_-]+/g, "") === dateHeader
    );
    if (columnIndex < 0) throw new Error(`The sheet is missing the Last Played ${group} column.`);
    const rowIndex = Number.isInteger(game.sheetRowIndex)
      ? game.sheetRowIndex
      : state.games.find((loadedGame) => loadedGame.name === game.name)?.sheetRowIndex;
    if (!Number.isInteger(rowIndex)) throw new Error("Could not locate this game in the sheet.");
    if (columnIndex > 25) throw new Error("The play-date column is outside the supported sheet range.");

    const value = formatSheetDate(new Date());
    await sendSheetWrite({
      range: `${String.fromCharCode(65 + columnIndex)}${rowIndex + 2}`,
      value,
    });

    let confirmed = false;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 400 : 800));
      const rows = await refreshSheet();
      if (sheetDateValuesMatch(value, rows[rowIndex + 1]?.[columnIndex])) {
        confirmed = true;
        break;
      }
    }
    if (!confirmed) {
      throw new Error("The sheet did not confirm the play date. Check the Apps Script deployment and refresh.");
    }

    const playedAt = Date.parse(value);
    setState((current) => ({
      ...current,
      results: (current.results || []).map((result) =>
        result.game.sheetRowIndex === rowIndex ||
        (!Number.isInteger(result.game.sheetRowIndex) && result.game.name === game.name)
          ? { ...result, game: { ...result.game, sheetRowIndex: rowIndex, [dateField]: playedAt } }
          : result
      ),
    }));
  }, [refreshSheet, state.games, state.sheetValues]);

  useEffect(() => {
    let cancelled = false;
    refreshSheet().catch((err) => {
      if (cancelled) return;
      console.error("Error loading sheet:", err);
      setState((s) => ({ ...s, sheetLoadError: String(err) }));
    });
    return () => {
      cancelled = true;
    };
  }, [refreshSheet, state.sheetSyncTrigger]);

  const updateGames = (games) => setState(s=>({...s, games}));
  const updateOptions = (audienceOptions) => setState(s=>({...s, audienceOptions}));
  const updateSettings = (settings) => setState(s=>({...s, settings}));

  return (
  <div className="app">
    <header className="topbar">
      <h1>Board Game Chooser</h1>
    </header>

    <nav className="mobile-nav">        <button onClick={()=> setState(s=>({...s, route: "input"}))}>Input</button>
        <button onClick={()=> setState(s=>({...s, route: "library"}))}>Library</button>
        <button onClick={()=> setState(s=>({...s, route: "results"}))}>Results</button>
      </nav>

      <main className="main-grid">
        <nav className="sidebar">
          <button onClick={()=> setState(s=>({...s, route: "input"}))}>Input</button>
          <button onClick={()=> setState(s=>({...s, route: "library"}))}>Library</button>
          <button onClick={()=> setState(s=>({...s, route: "results"}))}>Results</button>
        </nav>

        <section className="content">
          {state.route === "library" && <LibraryView state={state} refreshSheet={refreshSheet} />}
          {state.route === "results" && <ResultsView state={state} onLogPlay={logPlay} />}
          {(!state.route || state.route === "input") && <InputView state={state} setState={setState} />}
        </section>
      </main>

    </div>
  );
}