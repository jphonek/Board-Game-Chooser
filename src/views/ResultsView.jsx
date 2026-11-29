import React, { useEffect, useMemo, useState } from "react";

function sortResults(list, sortPreference) {
  if (sortPreference === "Random") {
    const shuffled = list.slice();
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
    }
    return shuffled;
  }
  if (sortPreference === "Longest Since Played - Guys") {
    return list.slice().sort((a, b) => (a.game.lastPlayedGuys || 0) - (b.game.lastPlayedGuys || 0));
  }
  if (sortPreference === "Longest Since Played - Family") {
    return list.slice().sort((a, b) => (a.game.lastPlayedFamily || 0) - (b.game.lastPlayedFamily || 0));
  }
  if (sortPreference === "Alphabetically") {
    return list.slice().sort((a, b) => a.game.name.localeCompare(b.game.name));
  }
  if (sortPreference === "Longest to shortest") {
    return list.slice().sort((a, b) =>
      (b.maxPlayTime || b.game.maxPlayTime || 0) - (a.maxPlayTime || a.game.maxPlayTime || 0)
    );
  }
  return list.slice().sort((a, b) =>
    (a.minPlayTime || a.game.minPlayTime || 0) - (b.minPlayTime || b.game.minPlayTime || 0)
  );
}

function getResultKey(result) {
  return result.game.sheetRowIndex ?? result.game.id;
}

function formatPlayTime(result) {
  if (result.minPlayTime === result.maxPlayTime) return `~${result.minPlayTime} min`;
  return `${result.minPlayTime}-${result.maxPlayTime} min`;
}

export default function ResultsView({ state, onLogPlay }) {
  const results = state.results || [];
  const showPlayTime = state.settings?.showPlayTime ?? true;
  const sortPreference = state.settings?.sortPreference ?? "Random";
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [showFilter, setShowFilter] = useState(false);
  const [showLogPlay, setShowLogPlay] = useState(false);
  const [savingPlay, setSavingPlay] = useState(false);
  const [logError, setLogError] = useState("");

  const orderedResults = useMemo(
    () => sortResults(results, sortPreference),
    [results, sortPreference]
  );
  const selectedResults = orderedResults.filter((result) => selectedKeys.has(getResultKey(result)));

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !savingPlay) {
        setShowFilter(false);
        setShowLogPlay(false);
        setLogError("");
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [savingPlay]);

  const toggleSelection = (key) => {
    setSelectedKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleLogPlay = async (group) => {
    if (!selectedResults[0] || savingPlay) return;
    setSavingPlay(true);
    setLogError("");
    try {
      await onLogPlay(selectedResults[0].game, group);
      setShowLogPlay(false);
    } catch (error) {
      setLogError(`Could not log the play. ${error.message}`);
    } finally {
      setSavingPlay(false);
    }
  };

  if (!results.length) return <div className="card">No games match your criteria.</div>;

  const title = sortPreference === "Alphabetically"
    ? "All games matching criteria:"
    : sortPreference === "Longest to shortest"
      ? "Games sorted from longest to shortest:"
      : sortPreference === "Longest Since Played - Guys"
        ? "Games longest since played (Guys):"
        : sortPreference === "Longest Since Played - Family"
          ? "Games longest since played (Family):"
          : sortPreference === "Random"
            ? "You should play:"
            : "Games sorted from shortest to longest:";

  const renderResult = (result, selectable) => {
    const key = getResultKey(result);
    const content = (
      <>
        <strong>{result.game.name}</strong>
        {showPlayTime && <span className="small"> ({formatPlayTime(result)})</span>}
      </>
    );

    if (!selectable) return <div className="game-row result-game" key={key}>{content}</div>;
    return (
      <button
        type="button"
        className={`game-row result-game${selectedKeys.has(key) ? " is-selected" : ""}`}
        key={key}
        aria-pressed={selectedKeys.has(key)}
        onClick={() => toggleSelection(key)}
      >
        {content}
      </button>
    );
  };

  return (
    <div className="results-view">
      <div className="results-heading">
        <h2>{title}</h2>
        {selectedResults.length > 0 && (
          <button type="button" className="results-filter-button" onClick={() => setShowFilter(true)}>
            Filter
          </button>
        )}
      </div>

      {sortPreference === "Random" ? (
        <>
          {orderedResults[0] && renderResult(orderedResults[0], true)}
          {orderedResults.length > 1 && <h3>No? How about:</h3>}
          {orderedResults.slice(1).map((result) => renderResult(result, true))}
        </>
      ) : (
        <div className="results-list">
          {orderedResults.map((result) => renderResult(result, true))}
        </div>
      )}

      {selectedResults.length === 1 && !showFilter && (
        <button type="button" className="results-log-play" onClick={() => setShowLogPlay(true)}>
          Log Play
        </button>
      )}

      {showFilter && (
        <div className="results-overlay" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setShowFilter(false);
        }}>
          <section className="results-dialog" role="dialog" aria-modal="true" aria-labelledby="filtered-results-title">
            <header className="results-dialog-header">
              <div>
                <p className="results-eyebrow">FILTERED RESULTS</p>
                <h2 id="filtered-results-title">Selected games</h2>
              </div>
              <button type="button" className="results-close" onClick={() => setShowFilter(false)} aria-label="Close filtered results">×</button>
            </header>
            <div className="results-list">
              {selectedResults.map((result) => renderResult(result, false))}
            </div>
          </section>
        </div>
      )}

      {showLogPlay && selectedResults.length === 1 && (
        <div className="results-overlay" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !savingPlay) setShowLogPlay(false);
        }}>
          <section className="results-dialog results-log-dialog" role="dialog" aria-modal="true" aria-labelledby="log-play-title">
            <header className="results-dialog-header">
              <div>
                <p className="results-eyebrow">LOG A PLAY</p>
                <h2 id="log-play-title">{selectedResults[0].game.name}</h2>
              </div>
              <button
                type="button"
                className="results-close"
                onClick={() => setShowLogPlay(false)}
                disabled={savingPlay}
                aria-label="Close log play"
              >×</button>
            </header>
            <p className="results-log-prompt">Who played?</p>
            <div className="results-log-options">
              <button type="button" className="results-log-choice" onClick={() => handleLogPlay("Guys")} disabled={savingPlay}>
                Guys
              </button>
              <button type="button" className="results-log-choice" onClick={() => handleLogPlay("Family")} disabled={savingPlay}>
                Family
              </button>
            </div>
            {savingPlay && <p className="results-log-status">Saving play…</p>}
            {logError && <div className="library-error" role="alert">{logError}</div>}
          </section>
        </div>
      )}
    </div>
  );
}
