# 과제 8 · 패스키 인증 구현 설명서

## 1. 무엇으로 붙였나

브라우저는 SimpleWebAuthn Browser 13.3.0, 서버는 SimpleWebAuthn Server 13.3.3을 사용합니다. 서버는 Cloudflare Worker와 D1을 사용합니다. 등록 응답에서 확인한 자격 증명 ID, COSE 공개키, 카운터, 전송 방식, 표시 이름, 등록 시각을 서버에 저장합니다. 인증기는 개인키를 보관합니다.

가상 인증기에서 서버 DB에 저장된 COSE 공개키 예시입니다.

```text
pQECAyYgASFYIEO6ZFVOVA1HPJmWL1I2D4NiMUB7egF8orzfkna0neGKIlggD7M1QwTc67re4jHq75UInk0kMxeAzWWgehxmM6qyaYs
```

위 값은 서명 검증용 공개키입니다. 가상 인증기로 시험했으며 실제 기기에서 등록할 때의 보관 위치는 브라우저의 패스키 선택 화면에서 확인할 수 있습니다. 등록 요청에는 자격 증명 응답의 attestationObject, authenticatorData, clientDataJSON, publicKey, publicKeyAlgorithm, transports 필드가 관찰됐습니다.

## 2. 왜 골랐나

WebAuthn의 등록 응답 파싱과 서명·출처·RP ID·사용자 검증 확인은 SimpleWebAuthn에 맡겼습니다. 과제에서는 공개 포트폴리오에 서버 측 계정과 자료 소유권을 연결하는 흐름을 직접 보여줄 수 있는 구성이 필요했습니다.

## 3. 어디를 어떻게 고쳤나

- [index.html](index.html)은 과제 1 원본입니다. [build.mjs](build.mjs)가 공개 포트폴리오 뒤에 [private-panel.html](private-panel.html)을 붙입니다.
- [passkeys.mjs](passkeys.mjs)는 등록·인증 요청에서 브라우저 WebAuthn 대화상자를 열고 결과를 서버에 전달합니다.
- [worker.mjs](worker.mjs)의 registerOptions와 registerVerify가 등록을 처리합니다. challenge와 consume은 서버가 발급한 챌린지를 브라우저와 목적에 연결해 5분간 유지하고 원자적으로 한 번만 소비합니다.
- 같은 파일의 loginVerify는 공개키로 서명을 확인한 다음 유효 기간 8시간인 서버 세션을 발급합니다. 브라우저에는 Secure·HttpOnly·SameSite 쿠키로 전달하고 DB에는 세션 토큰의 해시만 저장합니다.
- 같은 파일의 privateNotes는 세션의 계정 ID로 자료를 조회합니다. logout은 세션 행을 제거하며 deleteKey는 소유자가 가진 키만 삭제하고 연결 세션을 제거합니다.
- [DB 스키마](drizzle/0000_passkeys.sql)는 계정, 공개키, 챌린지, 세션, 계정별 가상 자료를 분리해 저장합니다.

## 4. 안 열리는 것을 확인한 기록

아래는 로컬 Chromium 가상 인증기 두 개 이상으로 수행한 실행 결과입니다. 계정은 가상 A와 가상 B를 사용했습니다. 쿠키, 챌린지 원문, 실제 자격 증명 ID는 생략합니다.

| 확인 | 통과 요청 | 거절 요청 |
|---|---|---|
| 비로그인 | 로그인 후 GET /api/private → 200, 내 자료 3건 | 인증 없이 GET /api/private → 401 |
| 타 계정 자료 | A와 B 각각 GET /api/private → 200, 각 3건 | GET /api/private?owner=[상대] 및 POST /api/private, owner=[상대] → 양방향 404. 양쪽 모두 자료 수 3건 유지 |
| 챌린지 | POST /api/login/verify, 검증된 자격 증명 → 200 | 같은 검증 요청을 다시 전송 → 409, “챌린지가 만료됐거나 이미 사용되었습니다.” |
| 패스키 삭제 | 두 키를 등록한 계정에서 한 키를 삭제하고 남은 키로 POST /api/login/verify → 200 | 삭제한 키로 POST /api/login/verify → 401, “등록된 패스키를 확인할 수 없습니다.” |
| 로그아웃 | 로그인한 쿠키로 GET /api/private → 200 | POST /api/logout 이후 같은 쿠키로 GET /api/private → 401 |
| 마지막 키 | 두 키 가운데 한 키의 POST /api/passkeys/delete → 200 | 하나 남은 키의 POST /api/passkeys/delete → 409 |

실행한 등록 옵션 3개의 챌린지가 서로 달랐고, 로그인 옵션 5개의 챌린지도 서로 달랐습니다. 공개 HTML에서 가상 실습 자료가 나타나지 않는 것을 확인했습니다. 브라우저 테스트의 자료 3건은 계정별로 만든 가상의 프로젝트 초안, 학습 체크리스트, 회고 메모입니다.

## 5. AI와 나

- AI에게 맡긴 일 · 패스키 등록·인증, 세션, 소유권 확인과 가상 인증기 검증을 구현했습니다.
- 내가 직접 판단한 일 · 확인 후 본인이 작성합니다.
- AI 제안을 따르지 않은 일 · 확인 후 본인이 작성합니다.

## 6. 아직 못 막은 것

등록된 패스키를 전부 잃어버리면 계정을 복구할 수 없습니다. 마지막 패스키 삭제는 차단하고 독립 인증기에 두 번째 키를 만들 수 있게 했습니다. 제출 전 본인의 기기에서 어떤 패스키 저장소를 선택했는지 직접 확인해야 합니다.
