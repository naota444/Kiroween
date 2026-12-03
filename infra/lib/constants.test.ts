import { describe, expect, it } from 'vitest';
import {
  GITHUB_BRANCH,
  GITHUB_OWNER,
  GITHUB_OWNER_ID,
  GITHUB_REPO,
  GITHUB_REPO_ID,
  GITHUB_REPO_NAME,
  WEB_BUCKET_PREFIX,
} from './constants.js';

describe('constants', () => {
  it('規約どおりの値を持つ', () => {
    expect(GITHUB_REPO).toBe('naota444/doodle-nearby');
    expect(GITHUB_BRANCH).toBe('main');
    expect(WEB_BUCKET_PREFIX).toBe('doodle-nearby-web-');
  });

  it('immutable subject に使う名前と ID を持つ(ID は数字の文字列)', () => {
    expect(GITHUB_OWNER).toBe('naota444');
    expect(GITHUB_OWNER_ID).toBe('332404299');
    expect(GITHUB_REPO_NAME).toBe('doodle-nearby');
    expect(GITHUB_REPO_ID).toBe('1455173037');
    expect(GITHUB_REPO).toBe(`${GITHUB_OWNER}/${GITHUB_REPO_NAME}`);
  });
});
