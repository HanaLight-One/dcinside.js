import axios, { AxiosInstance } from 'axios';
import { wrapper } from 'axios-cookiejar-support';
import * as cheerio from 'cheerio';
import FormData from 'form-data';
import path from 'node:path';
import type {
  ManagerGalleryType,
  PcCreatePostOptions,
  PcCreatePostResult,
  PcPostImage,
  PcSubmitClassification,
} from '../types';

const PC_ORIGIN = 'https://gall.dcinside.com';
const UPLOAD_ORIGIN = 'https://upimg.dcinside.com';
const DEFAULT_PC_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36';

const GALLERY_CONFIG: Record<ManagerGalleryType, { path: string; gallType: string }> = {
  minor: { path: 'mgallery', gallType: 'M' },
  mini: { path: 'mini', gallType: 'MI' },
  person: { path: 'person', gallType: 'PR' },
};

export function resolvePcGalleryType(galleryType: ManagerGalleryType) {
  const gallery = GALLERY_CONFIG[galleryType];
  if (!gallery) throw new Error(`지원하지 않는 galleryType입니다: ${galleryType}`);
  return gallery;
}

export function parsePcSubmitResponse(value: unknown): PcSubmitClassification {
  const parts = String(value ?? '').split('||').map(part => part.trim());
  const accepted = parts[0] === 'true';
  const marker = String(parts[1] || '').toLowerCase();

  if (accepted && /^\d+$/.test(marker)) {
    return { status: 'posted', success: true, postId: marker, definitive: true };
  }
  if (accepted) {
    return { status: 'ambiguous', success: false, reason: 'accepted-without-post-id', definitive: false };
  }
  if (parts[0] === 'false' && marker === 'v3') {
    return {
      status: 'challenge-required',
      success: false,
      challenge: 'recaptcha-v3',
      reason: 'v3',
      definitive: true,
    };
  }
  if (parts[0] === 'false' && marker === 'captcha') {
    return {
      status: 'challenge-required',
      success: false,
      challenge: 'captcha',
      reason: 'captcha',
      definitive: true,
    };
  }
  if (parts[0] === 'false') {
    return {
      status: 'rejected',
      success: false,
      reason: marker || 'rejected',
      definitive: true,
    };
  }
  return { status: 'ambiguous', success: false, reason: 'unrecognized-response', definitive: false };
}

function createClient(options: PcCreatePostOptions): AxiosInstance {
  const config: any = {
    jar: options.jar,
    withCredentials: true,
    timeout: 120000,
    maxRedirects: 5,
    headers: {
      'User-Agent': options.userAgent || DEFAULT_PC_UA,
      'Accept-Language': 'ko,en-US;q=0.9',
    },
  };
  if (typeof options.proxy !== 'undefined') config.proxy = options.proxy;
  return wrapper(axios.create(config));
}

function collectFormFields(html: string) {
  const $ = cheerio.load(html);
  const form = $('#write');
  if (form.length !== 1) throw new Error('PC 갤러리 글쓰기 폼을 찾을 수 없습니다.');
  const fields: Record<string, string> = {};
  form.find('input[name], textarea[name], select[name]').each((_, element) => {
    const input = $(element);
    const name = String(input.attr('name') || '').trim();
    if (!name || input.is(':disabled')) return;
    const inputType = String(input.attr('type') || '').toLowerCase();
    if (input.is('input') && ['checkbox', 'radio'].includes(inputType) && !input.is(':checked')) return;
    if (input.is('textarea')) fields[name] = input.text() || '';
    else if (input.is('select')) {
      fields[name] = input.find('option:selected').attr('value') ?? input.attr('value') ?? '';
    } else fields[name] = input.attr('value') ?? '';
  });
  return fields;
}

function imageContentType(image: PcPostImage) {
  if (image.contentType) return image.contentType;
  const extension = path.extname(image.filename).toLowerCase();
  if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg';
  if (extension === '.webp') return 'image/webp';
  if (extension === '.gif') return 'image/gif';
  return 'image/png';
}

async function uploadImage(
  client: AxiosInstance,
  options: PcCreatePostOptions,
  fields: Record<string, string>,
  image: PcPostImage,
  gallType: string,
  writeUrl: string,
) {
  const form = new FormData();
  form.append('files[]', image.data, {
    filename: path.basename(image.filename),
    contentType: imageContentType(image),
    knownLength: image.data.length,
  });
  form.append('id', options.galleryId);
  form.append('r_key', fields.r_key);
  form.append('gall_no', fields.gallery_no);
  form.append('_GALLTYPE_', gallType);

  const response = await client.post(
    `${UPLOAD_ORIGIN}/upimg_file.php?id=${encodeURIComponent(options.galleryId)}`,
    form,
    {
      headers: {
        ...form.getHeaders(),
        Origin: PC_ORIGIN,
        Referer: writeUrl,
        'User-Agent': options.userAgent || DEFAULT_PC_UA,
      },
      responseType: 'json',
      maxRedirects: 0,
      validateStatus: status => status >= 200 && status < 400,
    },
  );
  const payload = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
  const file = Array.isArray(payload?.files) ? payload.files[0] : undefined;
  const imageUrl = String(file?.web__url || file?.web2__url || file?.url || '').trim();
  const fileTempNo = String(file?.file_temp_no || '').trim();
  if (!file || file.error || !imageUrl || !/^\d+$/.test(fileTempNo)) {
    throw new Error('PC 갤러리 이미지 업로드 결과가 올바르지 않습니다.');
  }
  return { imageUrl, fileTempNo };
}

function imageHtml(uploads: Array<{ imageUrl: string; fileTempNo: string }>) {
  return uploads
    .map(({ imageUrl, fileTempNo }) =>
      `<p><img src="${imageUrl}" data-tempno="${fileTempNo}"></p><p><br></p>`)
    .join('');
}

export async function createPcPost(options: PcCreatePostOptions): Promise<PcCreatePostResult> {
  const {
    galleryId,
    galleryType,
    subject,
    content,
    afterImagesContent = '',
    headText,
    jar,
    images = [],
    signmark = false,
    extraFields = {},
  } = options || ({} as PcCreatePostOptions);
  if (!galleryId) throw new Error('galleryId는 필수입니다.');
  if (!galleryType) throw new Error('galleryType은 필수입니다.');
  if (!subject) throw new Error('subject는 필수입니다.');
  if (!content) throw new Error('content는 필수입니다.');
  if (!jar) throw new Error('PC 글쓰기에는 로그인 세션 jar가 필수입니다.');
  if (!Array.isArray(images)) throw new Error('images는 배열이어야 합니다.');
  if (images.length > 50) throw new Error('images는 최대 50장까지 허용됩니다.');
  if (typeof signmark !== 'boolean') throw new Error('signmark는 boolean이어야 합니다.');
  images.forEach((image, index) => {
    if (!image || !Buffer.isBuffer(image.data) || image.data.length === 0) {
      throw new Error(`images[${index}].data는 비어 있지 않은 Buffer여야 합니다.`);
    }
    if (!String(image.filename || '').trim()) throw new Error(`images[${index}].filename은 필수입니다.`);
  });

  const gallery = resolvePcGalleryType(galleryType);
  const client = createClient(options);
  const writeUrl = `${PC_ORIGIN}/${gallery.path}/board/write/?id=${encodeURIComponent(galleryId)}`;
  const writeResponse = await client.get(writeUrl, { responseType: 'text' });
  const fields = collectFormFields(String(writeResponse.data || ''));
  if (fields._GALLTYPE_ !== gallery.gallType || !fields.r_key || !fields.gallery_no || !fields.service_code) {
    throw new Error('PC 갤러리 글쓰기 필수 계약이 바뀌었습니다.');
  }

  const cookies = await jar.getCookies(PC_ORIGIN);
  const ciCookie = cookies.find(cookie => cookie.key === 'ci_c');
  if (!ciCookie?.value) throw new Error('PC 글쓰기에 필요한 ci_c 쿠키가 없습니다.');

  const uploads = [];
  for (const image of images) {
    uploads.push(await uploadImage(client, options, fields, image, gallery.gallType, writeUrl));
  }
  const memo = `${content}${imageHtml(uploads)}${afterImagesContent}`;

  const blockResponse = await client.post(
    `${PC_ORIGIN}/block/block/`,
    new URLSearchParams({ ci_t: ciCookie.value, block_key: String(fields.block_key || '') }).toString(),
    {
      headers: {
        'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'x-requested-with': 'XMLHttpRequest',
        Origin: PC_ORIGIN,
        Referer: writeUrl,
      },
      responseType: 'text',
    },
  );
  const refreshedBlockKey = String(blockResponse.data || '').trim();
  if (!refreshedBlockKey) throw new Error('PC 글쓰기 차단 검증 키를 준비하지 못했습니다.');

  Object.assign(fields, extraFields, {
    id: galleryId,
    _GALLTYPE_: gallery.gallType,
    subject,
    memo,
    headtext: headText === undefined ? String(fields.headtext || '') : String(headText),
    upload_status: images.length ? 'Y' : String(fields.upload_status || ''),
    block_key: refreshedBlockKey,
  });
  delete fields.add_watermark;
  if (signmark) fields.add_watermark = '1';

  const form = new URLSearchParams();
  Object.entries(fields).forEach(([name, value]) => form.set(name, String(value ?? '')));
  form.set('ci_t', ciCookie.value);
  form.set('mode', 'W');
  form.set('movieIdx', '');
  form.set('series_title', '[]');
  form.set('series_data', encodeURIComponent('[]'));
  form.set('headTail', '');
  form.set('pumx', 'false');
  form.set('code', '');
  form.set('bgm', '0');
  uploads.forEach((upload, index) => form.set(`file_write[${index}][file_no]`, upload.fileTempNo));

  await options.beforeSubmit?.();

  let submitResponse;
  try {
    // Exactly one final submission. The library intentionally never retries this request.
    submitResponse = await client.post(`${PC_ORIGIN}/board/forms/article_submit`, form.toString(), {
      headers: {
        'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'x-requested-with': 'XMLHttpRequest',
        Origin: PC_ORIGIN,
        Referer: writeUrl,
      },
      responseType: 'text',
      maxRedirects: 0,
      validateStatus: () => true,
    });
  } catch {
    return {
      success: false,
      status: 'ambiguous',
      definitive: false,
      reason: 'network-error-after-submit',
      responseStatus: 0,
      imageUrls: uploads.map(upload => upload.imageUrl),
    };
  }

  if (submitResponse.status < 200 || submitResponse.status >= 400) {
    return {
      success: false,
      status: 'rejected',
      definitive: true,
      reason: `http-${submitResponse.status}`,
      responseStatus: submitResponse.status,
      imageUrls: uploads.map(upload => upload.imageUrl),
    };
  }

  const parsed = parsePcSubmitResponse(submitResponse.data);
  return {
    ...parsed,
    responseStatus: submitResponse.status,
    imageUrls: uploads.map(upload => upload.imageUrl),
    redirectUrl: parsed.postId
      ? `${PC_ORIGIN}/${gallery.path}/board/view/?id=${encodeURIComponent(galleryId)}&no=${parsed.postId}`
      : undefined,
  };
}
