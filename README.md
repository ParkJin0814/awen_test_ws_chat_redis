# AWEN WS Chat (Redis) — 멀티 레플리카 WebSocket 채팅

`awen_test_ws_chat`을 기반으로, **Redis Pub/Sub**으로 인스턴스 간 메시지를 공유하는 테스트 프로젝트입니다.  
레플리카가 2개 이상이어도 어느 WAS에 붙어도 같은 채팅방으로 동작합니다.

## 구성

| 구분 | 경로 | 기술 |
|------|------|------|
| Frontend | `client/` | React 18 + Vite |
| Backend | `server/` | Node.js + Express + `ws` + `ioredis` |
| WS 경로 | `/ws/chat` | nginx-router `^/(ws\|websocket)/` 매칭 |
| 브로드캐스트 | Redis channel `awen:ws-chat` | Pub/Sub |
| 접속자 수 | Redis SET `awen:ws-chat:online` | `SADD` / `SREM` / `SCARD` |

## 동작 방식

```text
클라이언트 A → WAS #1 ──publish──┐
                                 ├─ Redis ──subscribe──► WAS #1·#2 로컬 클라이언트에게 전달
클라이언트 B → WAS #2 ──publish──┘
```

- WebSocket 연결은 여전히 각 인스턴스에만 유지됩니다.
- 채팅/입장/퇴장/닉네임 변경 이벤트는 Redis로 전파됩니다.
- `welcome`, `nickname_ok`는 해당 연결에만 보냅니다.

## 환경변수

Redis 연결 우선순위: `REDIS_URL` → `REDIS_*` → `DB_*` → `127.0.0.1:6379`

| 변수 | 설명 | 기본 |
|------|------|------|
| `APP_PORT` | HTTP·WS 리슨 포트 | `3000` (`PORT` 폴백) |
| `REDIS_URL` | Redis URL | — |
| `REDIS_HOST` | Redis 호스트 | — |
| `REDIS_PORT` | Redis 포트 | `6379` |
| `REDIS_PASSWORD` | Redis 비밀번호 | — |
| `REDIS_DB` | Redis DB index | `0` |
| `DB_HOST` 등 | AWEN이 Redis를 `DB_*`로 줄 때의 폴백 | — |

> AWEN 분석만 하고 관리형 Redis를 안 만들면 `REDIS_HOST=redis` placeholder가 들어가
> `ENOTFOUND redis`로 WAS가 기동 실패할 수 있다. 외부 Redis 주소를 직접 주입해야 한다.

로컬 예시는 `.env.example` 참고.

배포 시 `client/dist`는 레포에 포함되어 있으므로 루트 `npm run build`는 no-op이다.
프론트를 다시 빌드할 때만 `npm run build:client`를 사용한다.

## 로컬 실행

Redis가 떠 있어야 합니다.

```powershell
cd C:\Users\isklk\Desktop\work\3vi\infrastudy\projects\awen_test_ws_chat_redis
npm install
npm install --prefix client
npm run dev
```

- 프론트: http://localhost:5173
- API/WS: http://localhost:3000
- 헬스: http://localhost:3000/health

배포와 동일하게:

```powershell
npm run build
npm start
```

로컬에서 레플리카 2개 흉내:

```powershell
# 터미널 1
$env:APP_PORT=3000; npm start

# 터미널 2
$env:APP_PORT=3001; npm start
```

프론트는 각각 `localhost:3000`, `localhost:3001`로 열어 메시지 왕복을 확인합니다.

## AWEN 호스팅 배포

| 항목 | 값 |
|------|-----|
| 서비스 타입 | `was` |
| WAS 종류 | `nodejs` |
| Node 버전 | `20` 또는 `22` |
| 시작 명령 | `npm start` |
| 분석 경로 (필요 시) | web=`client`, was=`.` |
| Redis | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` 주입 |

프론트 수정 후:

```powershell
npm run build
git add client/dist
git commit -m "build: update client dist"
git push
```

배포 후 확인:

1. `/health` → `redis: "ok"`, `instance` 확인 (프로세스 기동마다 `hostname-<8자uuid>` 고유)
2. 브라우저 탭 2개로 메시지 왕복 (레플리카 2여도 동일 방)
3. `wscat -c wss://<배포도메인>/ws/chat`

## 멀티 인스턴스(Redis) 테스트 케이스

배포 URL을 `<URL>` 로 가정합니다. AWEN에서 **레플리카 2개 이상** + **외부 Redis(`REDIS_URL`)** 가 주입된 상태여야 합니다.

### 사전 확인

```bash
curl -s https://<URL>/health | jq
```

| 필드 | 기대값 | 의미 |
|------|--------|------|
| `ok` | `true` | Redis 연결 정상 |
| `redis` | `"ok"` | PING 성공 |
| `instance` | `hostname-<uuid>` | 이 요청이 도달한 WAS 프로세스 (기동마다 고유) |
| `online` | 숫자 | Redis SET 기준 전체 접속자 |
| `localClients` | 숫자 | 이 WAS에 직접 붙은 WS 수 |

`/health`를 여러 번 호출해 `instance` 값이 **2종류 이상** 나오면 레플리카가 2개 이상 떠 있는 것입니다.

### TC-1: Redis 연결 확인

1. `curl https://<URL>/health`
2. `redis: "ok"` 인지 확인
3. 실패 시 `REDIS_URL` 환경변수·비밀번호 재확인

### TC-2: 서로 다른 WAS에 붙었는지 확인 (핵심)

1. **일반 창**에서 `https://<URL>` 접속
2. 헤더 **「연결된 WAS: …」** 와 입장 메시지의 `WAS:` 값을 메모 (예: `hosting-xxx-a1b2c3d4`)
3. **시크릿 창**(또는 다른 브라우저)에서 같은 URL 접속
4. 두 번째 탭의 `WAS:` 끝 uuid 가 **첫 번째와 다르면** 서로 다른 레플리카(프로세스)에 붙은 것

> 스티키 세션 때문에 같은 브라우저 탭만 여러 개 열면 같은 WAS에 붙을 수 있습니다. 시크릿/다른 브라우저를 쓰세요.

### TC-3: Redis Pub/Sub 메시지 교차 전달

**전제:** TC-2에서 두 탭의 `WAS` 값이 서로 다름.

1. 탭 A 닉네임을 `alice`, 탭 B를 `bob`으로 변경
2. 탭 A에서 `hello from alice` 전송 → 탭 B에 표시되는지 확인
3. 탭 B에서 `hello from bob` 전송 → 탭 A에 표시되는지 확인
4. 양쪽 **접속자 수**가 `2명`으로 같게 보이는지 확인

**통과 기준:** 서로 다른 `WAS`인데도 채팅이 양방향으로 보임 → Redis Pub/Sub 동작.

### TC-4: 접속자 수가 Redis 기준인지 확인

1. TC-2 상태(탭 2개, 서로 다른 WAS) 유지
2. 한 탭에서 `curl https://<URL>/health` 실행
3. `online: 2` 이고 `localClients: 1` 이면, 전체 2명이 서로 다른 WAS에 1명씩 붙은 상태와 일치

### TC-5: 입·퇴장 이벤트 전파

1. 탭 A만 연결 → `1명`
2. 탭 B 연결 → 양쪽 `2명`, A에 `bob 님이 입장` 시스템 메시지
3. 탭 B 닫기 → A가 `2명 → 1명`, 퇴장 메시지 수신

### TC-6: 유휴 연결·재연결

1. 탭 하나를 **5분 이상** 방치
2. 끊기면 배지가 `끊김`으로 바뀌고 **자동 재연결** 시도 (1s → 2s → … 최대 30s 간격)
3. 또는 **「다시 연결」** 버튼으로 즉시 재연결
4. 재연결 후 메시지 송수신·`WAS` 표시·접속자 수 정상인지 확인

클라이언트는 25초마다 `{ "type": "ping" }` 을 보내 프록시 idle timeout을 완화합니다.

### TC-7: 로컬 대조 실험 (가장 확실)

배포 없이 로컬에서 **물리적으로 다른 프로세스** 2개로 검증:

```powershell
# 터미널 1
$env:APP_PORT=3000; npm start

# 터미널 2
$env:APP_PORT=3001; npm start
```

- `http://localhost:3000` 과 `http://localhost:3001` 각각 탭 열기
- `연결된 WAS` 값이 다르고 메시지가 교차하면 **다른 WAS + Redis** 경로가 확실함

### 실패 시 해석

| 관찰 | 가능한 원인 |
|------|-------------|
| `redis: "error"` | `REDIS_URL` 오류, Redis 다운 |
| 두 탭 `WAS` 같음 | 스티키 세션·우연히 같은 레플리카 (TC-2 재시도) |
| `WAS` 다른데 메시지 안 옴 | Pub/Sub 채널·Redis 연결 문제 |
| `WAS` 같고 메시지 됨 | 같은 레플리카 in-memory만으로도 동작 (Redis 미검증) |

## 메시지 프로토콜 (JSON)

원본 `awen_test_ws_chat`과 동일합니다.

| type | 방향 | 설명 |
|------|------|------|
| `welcome` | server→client | 입장, id/nickname/online/**instance** |
| `system` | server→client | 입퇴장·닉네임 변경 공지 |
| `chat` | 양방향 | 채팅 메시지 |
| `nickname` | client→server | 닉네임 변경 |
| `ping` | client→server | keepalive (25s 간격) |
| `pong` | server→client | ping 응답 |

## WebSocket 구현 메모

- 단일 `WebSocketServer` + `noServer: true` + 하나의 `upgrade` 핸들러
- `perMessageDeflate: false`
- Redis pub/sub는 `ioredis` 클라이언트 2개(pub·sub) 사용
