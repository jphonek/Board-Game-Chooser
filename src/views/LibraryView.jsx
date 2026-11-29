import React, { useEffect, useMemo, useState } from "react";
import { SHEET_VIEW_URL, formatSheetDate, sendSheetWrite, sheetDateValuesMatch } from "../sheets";
const TRUE_VALUES = new Set(["true", "1", "x", "yes", "y"]);

const normalize = (value) => String(value ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "");
const isTrue = (value) => TRUE_VALUES.has(String(value ?? "").trim().toLowerCase());
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findColumn(headers, ...names) {
  const wanted = new Set(names.map(normalize));
  return headers.findIndex((header) => wanted.has(normalize(header)));
}

function formatPlayerCounts(counts) {
  const players = [...new Map(counts
    .map((value) => {
      const match = String(value).trim().match(/^(\d+)(\+)?$/);
      return match ? [Number(match[1]), { count: Number(match[1]), label: `${match[1]}${match[2] || ""}` }] : null;
    })
    .filter(Boolean)
  ).values()].sort((a, b) => a.count - b.count);

  const ranges = [];
  for (let start = 0; start < players.length;) {
    let end = start;
    while (end + 1 < players.length && players[end + 1].count === players[end].count + 1) end += 1;
    ranges.push(start === end
      ? players[start].label
      : `${players[start].count}-${players[end].label}`);
    start = end + 1;
  }
  return ranges.join(", ");
}

function getPlayedBy(header) {
  const key = normalize(header);
  if (key === "lastplayedguys") return "Guys";
  if (key === "lastplayedfamily") return "Family";
  return null;
}

function cellValuesMatch(header, expected, actual) {
  if (getPlayedBy(header)) return sheetDateValuesMatch(expected, actual);
  return String(expected ?? "") === String(actual ?? "");
}

function getGameSummary(row, headers, audienceOptions) {
  const nameColumn = findColumn(headers, "name", "title", "objectname", "game");
  const minColumn = findColumn(headers, "minplaytime", "min", "min play time");
  const maxColumn = findColumn(headers, "maxplaytime", "max", "max play time");
  const combinedPlayers = findColumn(headers, "playercounts", "players");
  const combinedOptions = findColumn(headers, "playeroptions", "player options", "audience");
  const playerCounts = combinedPlayers >= 0 && row[combinedPlayers]
    ? String(row[combinedPlayers]).split(/[,;]+/).map((value) => value.trim()).filter(Boolean)
    : headers
      .map((header, index) => ({ header: String(header).trim(), index }))
      .filter(({ header, index }) => /^\d+\+?$/.test(header) && isTrue(row[index]))
      .map(({ header }) => header);
  let options = combinedOptions >= 0 && row[combinedOptions]
    ? String(row[combinedOptions]).split(/[,;]+/).map((value) => value.trim()).filter(Boolean)
    : audienceOptions.filter((option) => {
      const optionColumn = headers.findIndex((header) => normalize(header) === normalize(option));
      return optionColumn >= 0 && isTrue(row[optionColumn]);
    });

  options = [...new Set(options)];
  const min = minColumn >= 0 ? row[minColumn] : "";
  const max = maxColumn >= 0 ? row[maxColumn] : "";
  const playTime = min && max
    ? String(min) === String(max) ? `${min} min` : `${min}–${max} min`
    : min ? `${min}+ min` : max ? `Up to ${max} min` : null;

  return {
    name: row[nameColumn >= 0 ? nameColumn : 0] || "Untitled game",
    options,
    playerCounts,
    playTime,
  };
}

function isBooleanField(header, value) {
  const key = normalize(header);
  return ["true", "false"].includes(String(value ?? "").trim().toLowerCase()) ||
    key === "totaltime" ||
    key === "timebyplayer" ||
    /^\d+\+?$/.test(String(header).trim()) ||
    ["gamers", "family", "kids", "campaign", "party", "cooperative", "nolan", "reid", "steph"].includes(key);
}

function isNumericField(header) {
  return ["minplaytime", "maxplaytime", "min", "max", "min play time", "max play time"].includes(
    String(header).trim().toLowerCase()
  );
}

export default function LibraryView({ state, refreshSheet }) {
  const [query, setQuery] = useState("");
  const [activeGame, setActiveGame] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const sheetValues = state.sheetValues || [];
  const headers = sheetValues[0] || [];
  const games = useMemo(() => {
    return sheetValues.slice(1)
      .map((row, index) => ({ row, rowIndex: index, summary: getGameSummary(row, headers, state.audienceOptions || []) }))
      .filter(({ summary }) => summary.name !== "Untitled game" && String(summary.name).trim())
      .filter(({ summary }) => summary.name.toLowerCase().includes(query.trim().toLowerCase()))
      .sort((a, b) => a.summary.name.localeCompare(b.summary.name));
  }, [sheetValues, headers, state.audienceOptions, query]);

  useEffect(() => {
    if (!activeGame) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !saving) {
        setActiveGame(null);
        setSaveError("");
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeGame, saving]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await refreshSheet();
    } catch (error) {
      setSaveError(`Could not refresh the library: ${error.message}`);
    } finally {
      setRefreshing(false);
    }
  };

  const openGame = (rowIndex, row, isNew = false) => {
    setSaveError("");
    setActiveGame({ rowIndex, draft: [...row], isNew });
  };

  const closeGame = () => {
    setActiveGame(null);
    setSaveError("");
  };

  const sendWrite = async (payload) => {
    await sendSheetWrite(payload);
  };

  const refreshUntil = async (check) => {
    let rows;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await wait(attempt === 0 ? 400 : 800);
      rows = await refreshSheet();
      if (check(rows)) return rows;
    }
    throw new Error("The latest sheet data did not reflect the changes. Check the Apps Script deployment and try refreshing.");
  };

  const saveGame = async (event) => {
    event.preventDefault();
    if (!activeGame || saving) return;

    const nameColumn = findColumn(headers, "name", "title", "objectname", "game");
    const name = String(activeGame.draft[nameColumn >= 0 ? nameColumn : 0] ?? "").trim();
    if (!name) {
      setSaveError("A game title is required.");
      return;
    }

    setSaving(true);
    setSaveError("");
    try {
      if (activeGame.isNew) {
        await sendWrite({ action: "addRow", values: activeGame.draft });
        await refreshUntil((rows) => {
          const appended = rows[rows.length - 1] || [];
          return rows.length > sheetValues.length &&
            activeGame.draft.every((value, index) => String(appended[index] ?? "") === String(value ?? ""));
        });
      } else {
        const changes = activeGame.draft
          .map((value, index) => ({ value, index }))
          .filter(({ value, index }) => String(value ?? "") !== String(sheetValues[activeGame.rowIndex + 1]?.[index] ?? ""));

        for (const { value, index } of changes) {
          const column = String.fromCharCode(65 + index);
          await sendWrite({ range: `${column}${activeGame.rowIndex + 2}`, value });
        }

        await refreshUntil((rows) => changes.every(({ value, index }) =>
          cellValuesMatch(headers[index], value, rows[activeGame.rowIndex + 1]?.[index])
        ));
      }

      setActiveGame(null);
    } catch (error) {
      setSaveError(`Could not confirm the save. ${error.message}`);
    } finally {
      setSaving(false);
    }
  };

  const addGame = () => {
    if (!headers.length) {
      setSaveError("The sheet headers have not loaded yet.");
      return;
    }
    openGame(-1, new Array(headers.length).fill(""), true);
  };

  return (
    <div className="library-view">
      <header className="library-header">
        <div>
          <p className="library-eyebrow">YOUR COLLECTION</p>
          <h2>Game library</h2>
          <p className="library-subtitle">
            {games.length} {games.length === 1 ? "game" : "games"} · synced with Google Sheets
          </p>
        </div>
        <div className="library-actions">
          <button type="button" className="library-secondary" onClick={refresh} disabled={refreshing}>
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
          <a className="library-secondary library-sheet-link" href={SHEET_VIEW_URL} target="_blank" rel="noopener noreferrer">
            Open sheet
          </a>
          <button type="button" className="library-add" onClick={addGame}>+ Add game</button>
        </div>
      </header>

      {(state.sheetLoadError || (saveError && !activeGame)) && (
        <div className="library-error" role="alert">{saveError || `Unable to load Google Sheets: ${state.sheetLoadError}`}</div>
      )}

      <label className="library-search">
        <span aria-hidden="true">⌕</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find a game"
          aria-label="Find a game"
        />
      </label>

      {games.length ? (
        <div className="library-list">
          {games.map(({ row, rowIndex, summary }) => (
            <button
              type="button"
              className="library-game"
              key={`${rowIndex}-${summary.name}`}
              onClick={() => openGame(rowIndex, row)}
            >
              <span className="library-game-main">
                <strong>{summary.name}</strong>
                <span className="library-game-meta">
                  {summary.playTime && <span>{summary.playTime}</span>}
                      {summary.playerCounts.length > 0 && <span>{formatPlayerCounts(summary.playerCounts)} players</span>}
                </span>
                {summary.options.length > 0 && (
                  <span className="library-tags">
                    {summary.options.map((option) => <span className="library-tag" key={option}>{option}</span>)}
                  </span>
                )}
              </span>
              <span className="library-chevron" aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="library-empty">
          {state.sheetLoadError ? "The library is unavailable until the sheet can be loaded." : query ? "No games match your search." : "No games in the library yet."}
        </div>
      )}

      {activeGame && (
        <div
          className="library-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) closeGame();
          }}
        >
          <section className="library-dialog" role="dialog" aria-modal="true" aria-labelledby="library-dialog-title">
            <form onSubmit={saveGame}>
              <div className="library-dialog-header">
                <div>
                  <p className="library-eyebrow">{activeGame.isNew ? "NEW ENTRY" : "GAME DETAILS"}</p>
                  <h2 id="library-dialog-title">{activeGame.isNew ? "Add a game" : "Edit game"}</h2>
                </div>
                <button
                  type="button"
                  className="library-close"
                  onClick={closeGame}
                  disabled={saving}
                  aria-label="Close editor"
                >×</button>
              </div>
              <div className="library-fields">
                {headers.map((header, index) => {
                  if (!String(header).trim()) return null;
                  const value = activeGame.draft[index] ?? "";
                  const label = String(header).trim();
                  const booleanField = isBooleanField(header, value);
                  const playedBy = getPlayedBy(header);
                  const inputId = `game-field-${index}`;
                  return (
                    <div className={`library-field${booleanField ? " library-field-checkbox" : ""}`} key={`${index}-${label}`}>
                      {booleanField ? (
                        <>
                          <input
                            id={inputId}
                            type="checkbox"
                            checked={isTrue(value)}
                            onChange={(event) => setActiveGame((current) => {
                              const draft = [...current.draft];
                              draft[index] = event.target.checked ? "TRUE" : "FALSE";
                              return { ...current, draft };
                            })}
                          />
                          <label htmlFor={inputId}>{label}</label>
                        </>
                      ) : (
                        <>
                          <label htmlFor={inputId}>{label}</label>
                          <input
                            id={inputId}
                            type={isNumericField(header) ? "number" : "text"}
                            value={value}
                            onChange={(event) => setActiveGame((current) => {
                              const draft = [...current.draft];
                              draft[index] = event.target.value;
                              return { ...current, draft };
                            })}
                          />
                          {playedBy && (
                            <button
                              type="button"
                              className="library-played-today"
                              aria-label={`Mark ${playedBy} as played today`}
                              onClick={() => setActiveGame((current) => {
                                const draft = [...current.draft];
                                draft[index] = formatSheetDate(new Date());
                                return { ...current, draft };
                              })}
                            >
                              Played today
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              {saveError && <div className="library-error" role="alert">{saveError}</div>}
              <div className="library-dialog-actions">
                <button type="button" className="library-secondary" onClick={closeGame} disabled={saving}>Cancel</button>
                <button type="submit" className="library-add" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
