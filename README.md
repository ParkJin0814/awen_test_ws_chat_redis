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

1. `/health` → `redis: "ok"`, `instance` 확인 (레플리카마다 hostname 다를 수 있음)
2. 브라우저 탭 2개로 메시지 왕복 (레플리카 2여도 동일 방)
3. `wscat -c wss://<배포도메인>/ws/chat`

## 메시지 프로토콜 (JSON)

원본 `awen_test_ws_chat`과 동일합니다.

| type | 방향 | 설명 |
|------|------|------|
| `welcome` | server→client | 입장, id/nickname/online |
| `system` | server→client | 입퇴장·닉네임 변경 공지 |
| `chat` | 양방향 | 채팅 메시지 |
| `nickname` | client→server | 닉네임 변경 |

## WebSocket 구현 메모

- 단일 `WebSocketServer` + `noServer: true` + 하나의 `upgrade` 핸들러
- `perMessageDeflate: false`
- Redis pub/sub는 `ioredis` 클라이언트 2개(pub·sub) 사용
