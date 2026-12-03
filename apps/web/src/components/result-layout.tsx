import type { ReactNode } from 'react';
import '../styles/game.css';

type Props = {
  /** 結果の部品ごとの class(例: 'vote-result')。result-layout と並べて付ける */
  className: string;
  /** 読み上げ用の名前(section の aria-label) */
  label: string;
  /** 一番上に出す要約(勝者、点数、お題など) */
  summary: ReactNode;
  /** 要約の下に出す中身(絵、答えの一覧、コマなど) */
  children?: ReactNode;
};

/**
 * 結果の画面の共通の枠(プレイテスト 2)。要約、中身の順に並べる。
 * スクロールは、上の画面の room-screen__scroll が、バナーとまとめて行う(プレイテスト 4、判断 40)。props だけで動く
 */
export function ResultLayout({ className, label, summary, children }: Props) {
  return (
    <section className={`result-layout ${className}`} aria-label={label}>
      <div className="result-layout__summary">{summary}</div>
      <div className="result-layout__body">{children}</div>
    </section>
  );
}
