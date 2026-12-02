import type { ReactNode } from 'react';
import '../styles/game.css';

type Props = {
  /** 結果の部品ごとの class(例: 'vote-result')。result-layout と並べて付ける */
  className: string;
  /** 読み上げ用の名前(section の aria-label) */
  label: string;
  /** 一番上に出す要約(勝者、点数、お題など)。スクロールしない */
  summary: ReactNode;
  /** 要約の下に出す中身(絵、答えの一覧、コマなど)。はみ出したら、この中でスクロールする */
  children?: ReactNode;
};

/**
 * 結果の画面の共通の枠(プレイテスト 2)。要約を上に固定し、その下の中身をスクロールさせる。
 * どのモードでも、まず勝者や要約が見え、中身も全部見られる。props だけで動く
 */
export function ResultLayout({ className, label, summary, children }: Props) {
  return (
    <section className={`result-layout ${className}`} aria-label={label}>
      <div className="result-layout__summary">{summary}</div>
      <div className="result-layout__body">{children}</div>
    </section>
  );
}
