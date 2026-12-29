const { CookieJar } = require('tough-cookie');

jest.mock('../src/post/mobileCommon', () => ({
  ...jest.requireActual('../src/post/mobileCommon'),
  createMobileClient: jest.fn(),
}));

const { createMobileClient, WRITE_UPLOAD_URL } = require('../src/post/mobileCommon');
const { createMobilePost } = require('../src/post/mobileWrite');
const { createMobileComment } = require('../src/comment/mobileComment');

const turnstile = action => `<div id="dc-turnstile"></div><script>var dcTsSiteKey = 'site-key', dcTsAction = '${action}';</script>`;
const page = extra => `<meta name="csrf-token" content="csrf"><input id="user_id" value="member">
  <form id="writeForm"><input name="subject"><textarea name="memo"></textarea></form>${extra}`;

function mockClient(html, responses) {
  const post = jest.fn(async (url) => {
    if (url.endsWith('/ajax/access')) return { status: 200, data: { Block_key: 'key' } };
    const match = Object.keys(responses).find(suffix => url.endsWith(suffix));
    return { status: 200, data: match ? responses[match] : '' };
  });
  createMobileClient.mockReturnValue({ post, get: async () => ({ status: 200, headers: {}, data: html }) });
  return post;
}

const callTo = (post, suffix) => post.mock.calls.find(([url]) => url.endsWith(suffix));
const postOptions = () => ({ galleryId: 'g', subject: '제목', content: '본문', jar: new CookieJar() });

describe('Turnstile 보안 확인', () => {
  const cause = '보안 확인 진행 중입니다. 1~2초 뒤 다시 등록해 주세요.';

  test('사전검사에서 거절되면 글을 제출하지 않고 보안 확인 정보를 돌려준다', async () => {
    const post = mockClient(page(turnstile('write')), { '/ajax/w_filter': { result: false, cause } });
    const result = await createMobilePost(postOptions());
    expect(result).toMatchObject({
      success: false,
      message: 'Turnstile 보안 확인 필요',
      challenge: { type: 'turnstile' },
    });
    expect(callTo(post, WRITE_UPLOAD_URL)).toBeUndefined();
  });

  test('위젯이 없는 페이지의 거절에는 challenge를 붙이지 않는다', async () => {
    mockClient(page(''), { '/ajax/w_filter': { result: false, cause: '금지 단어' } });
    const result = await createMobilePost(postOptions());
    expect(result).toMatchObject({ success: false, message: '금지 단어' });
    expect(result.challenge).toBeUndefined();
  });

  test('댓글 거절에서 보안 확인을 구분한다', async () => {
    mockClient(page(turnstile('comment')), { '/ajax/comment-write': { result: false, cause } });
    const result = await createMobileComment({ galleryId: 'g', postId: 1, content: '댓글', jar: new CookieJar() });
    expect(result).toMatchObject({ success: false, challenge: { type: 'turnstile' } });
  });
});
