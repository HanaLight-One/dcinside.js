const { Cookie, CookieJar } = require('tough-cookie');

jest.mock('axios', () => ({
  __esModule: true,
  default: { create: jest.fn() },
  create: jest.fn(),
}));

jest.mock('axios-cookiejar-support', () => ({
  wrapper: jest.fn(client => client),
}));

const axios = require('axios').default;
const {
  createPcPost,
  parsePcSubmitResponse,
  resolvePcGalleryType,
} = require('../src/post/pcWrite');

const writeHtml = `
  <form id="write">
    <input name="_GALLTYPE_" value="MI">
    <input name="r_key" value="r-key">
    <input name="gallery_no" value="77">
    <input name="service_code" value="service-code">
    <input name="block_key" value="old-block">
    <input name="headtext" value="0">
  </form>
`;

async function loginJar() {
  const jar = new CookieJar();
  await jar.setCookie(
    new Cookie({ key: 'ci_c', value: 'csrf-cookie', domain: 'gall.dcinside.com', path: '/' }),
    'https://gall.dcinside.com',
  );
  return jar;
}

describe('PC gallery writer', () => {
  beforeEach(() => jest.clearAllMocks());

  test('resolves mini gallery paths and classifies submission responses', () => {
    expect(resolvePcGalleryType('mini')).toEqual({ path: 'mini', gallType: 'MI' });
    expect(parsePcSubmitResponse('true||12345')).toEqual({
      status: 'posted', success: true, postId: '12345', definitive: true,
    });
    expect(parsePcSubmitResponse('false||v3')).toEqual({
      status: 'challenge-required', success: false, challenge: 'recaptcha-v3',
      reason: 'v3', definitive: true,
    });
    expect(parsePcSubmitResponse('false||captcha')).toEqual({
      status: 'challenge-required', success: false, challenge: 'captcha',
      reason: 'captcha', definitive: true,
    });
    expect(parsePcSubmitResponse('true||')).toEqual({
      status: 'ambiguous', success: false, reason: 'accepted-without-post-id', definitive: false,
    });
  });

  test('uploads mini-gallery images in order and submits exactly once', async () => {
    const events = [];
    const get = jest.fn().mockResolvedValue({ status: 200, data: writeHtml });
    const post = jest.fn(async url => {
      if (url.startsWith('https://upimg.dcinside.com/')) {
        events.push('upload');
        return { status: 200, data: { files: [{ web__url: 'https://dcimg.test/one.png', file_temp_no: '101' }] } };
      }
      if (url === 'https://gall.dcinside.com/block/block/') {
        events.push('block');
        return { status: 200, data: 'fresh-block' };
      }
      if (url === 'https://gall.dcinside.com/board/forms/article_submit') {
        events.push('submit');
        return { status: 200, data: 'false||v3' };
      }
      throw new Error(`unexpected URL: ${url}`);
    });
    axios.create.mockReturnValue({ get, post });

    const result = await createPcPost({
      galleryId: 'soonham',
      galleryType: 'mini',
      subject: '테스트 제목',
      content: '<p>앞</p>',
      afterImagesContent: '<p>뒤</p>',
      headText: 0,
      jar: await loginJar(),
      images: [{ data: Buffer.from('png-data'), filename: 'one.png', contentType: 'image/png' }],
      beforeSubmit: () => events.push('before-submit'),
    });

    expect(get).toHaveBeenCalledWith(
      'https://gall.dcinside.com/mini/board/write/?id=soonham',
      { responseType: 'text' },
    );
    const submitCalls = post.mock.calls.filter(([url]) => url === 'https://gall.dcinside.com/board/forms/article_submit');
    expect(submitCalls).toHaveLength(1);
    expect(events).toEqual(['upload', 'block', 'before-submit', 'submit']);
    expect(submitCalls[0][1]).toContain('_GALLTYPE_=MI');
    expect(submitCalls[0][1]).toContain('file_write%5B0%5D%5Bfile_no%5D=101');
    expect(submitCalls[0][1]).toContain('headtext=0');
    expect(result).toEqual(expect.objectContaining({
      success: false,
      status: 'challenge-required',
      challenge: 'recaptcha-v3',
      definitive: true,
      responseStatus: 200,
      imageUrls: ['https://dcimg.test/one.png'],
    }));
  });

  test('returns a posted mini-gallery URL only with a numeric post id', async () => {
    const get = jest.fn().mockResolvedValue({ status: 200, data: writeHtml });
    const post = jest.fn(async url => {
      if (url === 'https://gall.dcinside.com/block/block/') return { status: 200, data: 'fresh-block' };
      if (url === 'https://gall.dcinside.com/board/forms/article_submit') return { status: 200, data: 'true||98765' };
      throw new Error(`unexpected URL: ${url}`);
    });
    axios.create.mockReturnValue({ get, post });

    const result = await createPcPost({
      galleryId: 'soonham', galleryType: 'mini', subject: '제목', content: '<p>본문</p>',
      headText: 0, jar: await loginJar(),
    });

    expect(result).toEqual(expect.objectContaining({
      success: true,
      status: 'posted',
      definitive: true,
      postId: '98765',
      redirectUrl: 'https://gall.dcinside.com/mini/board/view/?id=soonham&no=98765',
    }));
  });

  test('marks a network failure after final submission as ambiguous without retrying', async () => {
    const get = jest.fn().mockResolvedValue({ status: 200, data: writeHtml });
    const post = jest.fn(async url => {
      if (url === 'https://gall.dcinside.com/block/block/') return { status: 200, data: 'fresh-block' };
      if (url === 'https://gall.dcinside.com/board/forms/article_submit') throw new Error('socket closed');
      throw new Error(`unexpected URL: ${url}`);
    });
    axios.create.mockReturnValue({ get, post });

    const result = await createPcPost({
      galleryId: 'soonham', galleryType: 'mini', subject: '제목', content: '<p>본문</p>',
      jar: await loginJar(),
    });

    expect(post.mock.calls.filter(([url]) => url === 'https://gall.dcinside.com/board/forms/article_submit')).toHaveLength(1);
    expect(result).toEqual(expect.objectContaining({
      success: false,
      status: 'ambiguous',
      definitive: false,
      reason: 'network-error-after-submit',
      responseStatus: 0,
    }));
  });
});
