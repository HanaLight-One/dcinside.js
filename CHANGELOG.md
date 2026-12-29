# Changelog

모든 눈에 띄는 변경 사항은 이 파일에 기록합니다.

## [Unreleased]

- HanaLight 포크: GurumNyang 1.16.0 (6ddcd9a)에서 댓글 페이지 병합, 부분 수집 표시, HTTP 재시도 횟수 처리를 선별 반영했다. 보안 확인 응답은 재시도하지 않고 Turnstile 감지 결과는 종류만 제공한다.
- feat: `createPost({ galleryType })`로 PC 마이너·미니·인물 갤러리 글쓰기 지원
- feat: PC 이미지 앞·뒤 HTML과 최대 50장 순서 업로드 지원
- feat: 모바일 이미지 `start`, `end`, `inline` 배치와 기존 워터마크 비활성 옵션 호환
- safety: PC 최종 제출은 한 번만 전송하고 `v3`, `captcha`, 거절, 불명확 결과를 구조화
- test: 빌드 후에도 동작하는 무출력 타입 검사와 최신 `agent-base` Jest 변환 지원

## [1.15.1] - 2026-07-27
- fix: 체크하지 않은 이미지 서명 필드가 자동 전송되던 문제 수정
- feat: `createPost()`에 기본값 `false`인 `signmark` 옵션 추가

## [1.13.0] - 2026-07-17
- feat: 모바일 게시글 작성 시 `images` 배열로 이미지 파일 첨부 지원
- validate: 이미지 Buffer, 파일명, `image/*` MIME 타입 검증
- security: multipart 파일명 개행 차단 및 `axios`, `form-data` 패치 버전 상향
- fix: 이미지를 별도 업로드한 뒤 반환된 CDN URL을 본문에 삽입하도록 실제 모바일 작성 흐름 반영
- fix: `location.href = ...` 형식의 등록 응답에서도 게시글 번호 추출

## [1.12.0] - 2026-03-22
- feat: `proxy` 옵션 추가
  - `getPostList`, `getPost`, `getPosts`, `search`, `getAutocomplete`
  - `mobileLogin`, `createPost`, `deletePost`, `createComment`, `deleteComment`
- fix: TypeScript 선언에서 raw scraper 시그니처와 `jar`/`proxy` 옵션 누락 보정
- fix: `node run`이 로컬 개발 환경에서도 CLI를 정상 해석하도록 실행 경로 보강

## [1.10.0] - 2025-10-28
- feat: 실시간 베스트 추천(실베추) 공개 API 추가
  - `dc.recommendBest({ galleryId, postId, jar?, userAgent?, proxy? })`
  - 프록시 설정(`AxiosProxyConfig | false`) 지원
  - CSRF 토큰 자동 추출 및 응답 정규화(`success`, `message`, `responseStatus`, `raw`)
- docs: README에 실베추 사용법 및 API 레퍼런스 추가

## [1.9.0]
- 릴리스 태그 정리 (내부)
