"use client";

import type { Copy } from "../lib/copy";
import {
  explorerUrl,
  formatTime,
  shortAddress,
  truncateHash,
} from "../lib/format";
import type { StoredHistoryEntry } from "../lib/passkey/storage";

interface HistoryListProps {
  copy: Copy;
  language: "id" | "en";
  entries: StoredHistoryEntry[];
}

export default function HistoryList({ copy, language, entries }: HistoryListProps) {
  return (
    <section className="card" aria-labelledby="history-title">
      <div className="card-head">
        <h2 id="history-title" style={{ fontSize: "clamp(22px, 2vw, 28px)" }}>
          {copy.txHistoryTitle}
        </h2>
      </div>
      <p className="public-note" style={{ marginTop: 0 }}>
        {copy.txHistoryNote}
      </p>
      {entries.length === 0 ? (
        <p className="stored-empty">{copy.txHistoryEmpty}</p>
      ) : (
        <ul className="history-list">
          {entries.map((entry) => (
            <li key={entry.id} className="history-item">
              <div className="history-top">
                <b>{copy.txHistoryKinds[entry.kind]}</b>
                <span className={`badge ${entry.status}`}>
                  {copy.txHistoryStatus[entry.status]}
                </span>
              </div>
              <div className="history-meta">
                <span>{formatTime(entry.createdAt, language)}</span>
                {entry.amountUsdc ? <span>{entry.amountUsdc} USDC</span> : null}
                {entry.recipient ? (
                  <span className="mono">{shortAddress(entry.recipient, 8, 6)}</span>
                ) : null}
              </div>
              {entry.hash ? (
                <div className="history-meta">
                  <code className="mono">{truncateHash(entry.hash, 12, 10)}</code>
                  <a
                    className="text-link"
                    href={explorerUrl(entry.hash)}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontSize: 12 }}
                  >
                    {copy.txOpenExplorer}
                  </a>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
