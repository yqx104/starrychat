import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { MessageBody } from '../src/features/chat/MessageBody';

it('renders readable Markdown and copies a fenced block without copying its toolbar', async () => {
  const user = userEvent.setup();
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  render(
    <MessageBody
      content={
        '## 下一步\n\n- 保留层次\n- 减少噪音\n\n```ts\nconst ready = true;\n```\n\n| 项目 | 状态 |\n| --- | --- |\n| 界面 | 完成 |'
      }
    />,
  );
  expect(screen.getByRole('heading', { name: '下一步', level: 2 })).toBeTruthy();
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByRole('table')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: '复制代码' }));
  await waitFor(() => expect(copy).toHaveBeenCalledWith('const ready = true;\n'));
  expect(screen.getByRole('button', { name: '已复制' })).toBeTruthy();
});

it('does not execute HTML, render remote image requests, or allow executable link URLs', () => {
  const view = render(
    <MessageBody
      content={
        '<script>window.bad = true</script>\n\n[bad](javascript:alert%281%29)\n\n![附件](https://example.com/tracker.png)\n\n[文档](https://example.com/docs)'
      }
    />,
  );
  expect(view.container.querySelector('script')).toBeNull();
  expect(view.container.querySelector('img')).toBeNull();
  expect(view.container.querySelector('a[href^="javascript:"]')).toBeNull();
  expect(screen.getByRole('link', { name: '文档' }).getAttribute('rel')).toBe(
    'noopener noreferrer',
  );
});
