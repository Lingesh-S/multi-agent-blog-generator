import { useEffect, useState } from "react";
import { EditorPage } from "./EditorPage";
import { Home } from "./Home";
import { TopBar } from "./TopBar";
import { BLANK, type NewDraft } from "./lib/api";

export function App() {
  // Every navigation gets a new key, so an editor never carries over to another draft
  const [page, setPage] = useState({ hash: window.location.hash, key: 0 });
  const [newDraft, setNewDraft] = useState<NewDraft | null>(null);

  useEffect(() => {
    const onChange = () => {
      setPage(({ key }) => ({ hash: window.location.hash, key: key + 1 }));
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);

  const openNew = (draft: NewDraft) => {
    setNewDraft(draft);
    window.location.hash = "#/new";
  };

  const draftId = page.hash.match(/^#\/draft\/(\w+)$/)?.[1];
  const isNew = page.hash === "#/new";
  return (
    <>
      <TopBar />
      {draftId || isNew
        ? <EditorPage key={page.key} draftId={draftId ?? null} newDraft={newDraft ?? BLANK} />
        : <Home key={page.key} onCreate={openNew} />}
    </>
  );
}
