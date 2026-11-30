import { defineConfig } from 'vitest/config';

// `.worktrees/` 아래 작업 사본이 같은 테스트를 두 번 수집하는 것을 막는다.
// (git worktree 를 레포 안에 만들면 vitest 기본 glob 이 그것까지 훑는다.)
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
