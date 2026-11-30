// 유튜브 IFrame Player API 불러오기와 플레이어 만들기 (SPEC 6·7장)
// 외부 스크립트는 https://www.youtube.com/iframe_api 하나만 쓴다.

const YOUTUBE_API_URL = 'https://www.youtube.com/iframe_api';
let apiPromise = null;

// 플레이어 상태 값 (YT.PlayerState와 같음)
export const PLAYER_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
};

export function loadYouTubeApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const previousCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previousCallback === 'function') previousCallback();
      resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = YOUTUBE_API_URL;
    script.onerror = () => {
      apiPromise = null;
      reject(new Error('유튜브 API를 불러오지 못했습니다. 인터넷 연결을 확인하세요.'));
    };
    document.head.append(script);
  });
  return apiPromise;
}

// onError 코드 설명 (유튜브 IFrame API 문서의 코드 값)
export function describeYoutubeError(code) {
  switch (code) {
    case 2: return '잘못된 영상 ID 또는 매개변수';
    case 5: return 'HTML5 플레이어 오류';
    case 100: return '영상을 찾을 수 없음 (삭제 또는 비공개)';
    case 101:
    case 150: return '영상 소유자가 다른 사이트에서의 재생(퍼가기)을 허용하지 않음';
    case 153: return '요청에 HTTP Referer가 없음 (서버로 띄웠는지 확인)';
    default: return '알 수 없는 오류';
  }
}

// 플레이어 만들기. hostEl은 iframe으로 바뀐다.
export function createYoutubePlayer(hostEl, {
  videoId, startSec = null, endSec = null, width = 480, height = 270,
  onReady, onStateChange, onError, onPlaybackRateChange,
}) {
  // SPEC 7장 playerVars: 단축키 끄기(disablekb), 컨트롤 숨김, 관련 영상 최소화, 인라인 재생
  const playerVars = {
    controls: 0,
    disablekb: 1,
    rel: 0,
    playsinline: 1,
    enablejsapi: 1,
    origin: location.origin,
  };
  if (startSec != null) playerVars.start = Math.floor(startSec);
  if (endSec != null) playerVars.end = Math.ceil(endSec);

  return new window.YT.Player(hostEl, {
    width,
    height,
    videoId,
    playerVars,
    events: {
      onReady: (e) => onReady?.(e),
      onStateChange: (e) => onStateChange?.(e),
      onError: (e) => onError?.(e),
      onPlaybackRateChange: (e) => onPlaybackRateChange?.(e),
    },
  });
}
