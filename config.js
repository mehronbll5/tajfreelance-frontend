/* Runtime configuration. Loaded before every other script (see index.html).
   Leave empty for local development: the app then uses http://localhost:8080/api/v1 and ws://localhost:8080/ws-chat.
   Production example (always https/wss):
     window.TAJ_API_BASE = 'https://api.tajfreelance.tj/api/v1';
     window.TAJ_WS_BASE  = 'wss://api.tajfreelance.tj/ws-chat';
   TAJ_WS_BASE may stay empty: it is derived from TAJ_API_BASE (https -> wss, /api/v1 -> /ws-chat). */
window.TAJ_API_BASE = window.TAJ_API_BASE || '';
window.TAJ_WS_BASE = window.TAJ_WS_BASE || '';
