import type { ClientMessage } from '@doodle-nearby/core';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { EntryScreen } from './components/entry-screen.js';
import { RoomScreen } from './components/room-screen.js';
import { requestGeohash } from './geo/request-geohash.js';
import { LABELS } from './labels.js';
import { openConnection } from './net/connection.js';
import type { Connection } from './net/connection.js';
import { buildWsUrl } from './net/ws-url.js';
import { INITIAL_STATE, reducer } from './state/app-state.js';
import type { AppAction } from './state/app-state.js';

export function App() {
  const [state, dispatch] = useReducer(reducer, INITIAL_STATE);
  const connectionRef = useRef<Connection | null>(null);
  // Back to start で増やし、接続の useEffect をやり直す
  const [connectionEpoch, setConnectionEpoch] = useState(0);

  const sendMessage = useCallback((message: ClientMessage) => {
    connectionRef.current?.send(message);
  }, []);

  // ---- 接続 ----
  useEffect(() => {
    // StrictMode では先に作った接続がすぐ閉じる。その onClose を無視するための印
    let disposed = false;
    const connection = openConnection(buildWsUrl(window.location), {
      onOpen: () => {
        if (!disposed) dispatch({ type: 'connection_opened' });
      },
      onMessage: (message) => {
        if (!disposed) dispatch({ type: 'server_message', message, receivedAt: Date.now() });
      },
      onClose: () => {
        if (!disposed) dispatch({ type: 'connection_closed' });
      },
    });
    connectionRef.current = connection;

    return () => {
      disposed = true;
      connection.close();
      if (connectionRef.current === connection) {
        connectionRef.current = null;
      }
    };
  }, [connectionEpoch]);

  // ---- 位置情報(最初の1回だけ。Back to start でも取り直さない) ----
  useEffect(() => {
    let cancelled = false;
    void requestGeohash(navigator.geolocation).then((result) => {
      if (cancelled) return;
      dispatch(
        result.ok
          ? { type: 'location_ready', geohash: result.geohash }
          : { type: 'location_unavailable' },
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // ---- 部屋の一覧の要求(位置が決まったとき、Leave のあと、再接続のとき) ----
  const geohash = state.location.status === 'ready' ? state.location.geohash : null;
  const inRoom = state.room !== null;
  useEffect(() => {
    if (state.connection === 'open' && geohash !== null && !inRoom) {
      sendMessage({ type: 'join', roomId: null, roomCode: null, geohash });
    }
  }, [state.connection, geohash, inRoom, sendMessage]);

  // ---- 操作 ----
  const handleAction = useCallback(
    (action: AppAction) => {
      // Leave は room_left を待たずに入口へ戻り、サーバーにも知らせる
      if (action.type === 'left_room' && state.room !== null) {
        sendMessage({ type: 'leave', roomId: state.room.roomId });
      }
      dispatch(action);
    },
    [sendMessage, state.room],
  );

  const handleBackToStart = useCallback(() => {
    dispatch({ type: 'reset_connection' });
    setConnectionEpoch((epoch) => epoch + 1);
  }, []);

  // ---- 表示 ----
  let screen;
  if (state.connection === 'closed') {
    screen = (
      <div className="lost-screen">
        <p>{LABELS.connectionLost}</p>
        <button className="btn btn--primary" onClick={handleBackToStart}>
          {LABELS.backToStart}
        </button>
      </div>
    );
  } else if (state.room !== null) {
    screen = (
      <RoomScreen
        roomId={state.room.roomId}
        roomCode={state.room.roomCode}
        game={state.room.game}
        you={state.room.you}
        participants={state.room.participants}
        drawings={state.room.drawings}
        comment={state.room.comment}
        comments={state.room.comments}
        secret={state.room.secret}
        answerError={state.room.answerError}
        answers={state.room.answers}
        sendStatus={state.send.status}
        onAction={handleAction}
        onSendMessage={sendMessage}
      />
    );
  } else {
    screen = (
      <EntryScreen
        location={state.location}
        rooms={state.rooms}
        entry={state.entry}
        onAction={handleAction}
        onSendMessage={sendMessage}
      />
    );
  }

  return (
    <div className="app">
      {screen}
      <div className="landscape-warning">{LABELS.turnPhoneUpright}</div>
    </div>
  );
}
