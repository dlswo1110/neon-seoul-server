# 네온 서울 공용 서버

이 폴더 하나면 누구나 링크로 접속해서 같이 플레이할 수 있다. 로그인이 필요 없고, 따로 설치할 패키지도 없다 (Node.js 18 이상만 있으면 된다).

- `index.html` — 게임 (공용 서버에 붙도록 만든 버전)
- `server.js` — 게임을 내려주고 채널(1~6, 채널당 24명)을 이어 주는 서버
- `package.json` — 호스팅 서비스가 `npm start`로 서버를 켤 때 쓴다

## 방법 1. 지금 바로 링크 만들기 (내 컴퓨터가 서버)

컴퓨터가 켜져 있는 동안만 열린다. 친구와 바로 해 볼 때 좋다.

1. Node.js 설치: https://nodejs.org 에서 LTS 버전을 받아 설치한다.
2. 터미널에서 이 폴더로 가서 서버를 켠다.
   ```
   cd ~/Desktop/neon-seoul-server
   node server.js
   ```
   `http://localhost:8080` 을 열면 게임이 뜬다.
3. 새 터미널 창에서 공개 링크를 만든다 (맥 기준, Homebrew 필요).
   ```
   brew install cloudflared
   cloudflared tunnel --url http://localhost:8080
   ```
   화면에 나오는 `https://○○○.trycloudflare.com` 주소가 공용 링크다. 이 주소를 친구에게 보내면 된다.
   (터미널을 닫으면 링크도 사라지고, 다시 켜면 주소가 바뀐다.)

## 방법 2. 24시간 열려 있는 링크 (Render 무료 호스팅 예시)

1. GitHub에 새 저장소를 만들고 이 폴더의 파일 4개를 올린다.
2. https://render.com 가입 → **New → Web Service** → 그 저장소를 고른다.
3. Runtime: **Node**, Build Command: 비워 두거나 `npm install`, Start Command: `node server.js`, 요금제: **Free**.
4. 배포가 끝나면 `https://이름.onrender.com` 주소가 생긴다. 이게 공용 링크다.
   무료 요금제는 한동안 아무도 없으면 잠들어서, 첫 접속이 30초~1분쯤 걸릴 수 있다.

Railway, Fly.io 같은 다른 Node 호스팅도 똑같이 `node server.js`로 돌아간다. 웹소켓(`/ws`)만 지원하면 된다. 서버는 `PORT` 환경 변수를 따른다.

## 알아 둘 것

- 링크만 있으면 누구나 들어올 수 있다. 채팅은 낯선 사람도 쓸 수 있으니 링크는 아는 사람에게만 보내자.
- 시민·차량·경찰·임무·돈은 각자 화면에서 따로 돌아가고, 서로 보이는 건 플레이어와 그 차, 총격, 채팅이다.
- 진행 상황(돈, 무기)은 각자 브라우저에 저장된다.
