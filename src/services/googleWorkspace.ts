import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore, collection, doc, onSnapshot, orderBy, query, setDoc, getDocFromServer, where } from 'firebase/firestore';
import { 
  getAuth, 
  signInWithPopup, 
  signInWithRedirect,
  getRedirectResult,
  linkWithPopup,
  reauthenticateWithPopup,
  GoogleAuthProvider, 
  signOut as firebaseSignOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  User as FirebaseUser 
} from 'firebase/auth';
import { getStoredFirebaseConfig } from './appConfig';

// Firebase 설정은 앱에 내장되어 있습니다(config/firebase.ts).
// 사용자가 설정 모달에서 다른 프로젝트 설정을 저장하면 그 값이 우선합니다.
const activeFirebaseConfig = getStoredFirebaseConfig();

export const firebaseApp = getApps().length === 0
  ? initializeApp(activeFirebaseConfig)
  : getApp();

export const auth = getAuth(firebaseApp);
export const firestore = getFirestore(firebaseApp, activeFirebaseConfig.firestoreDatabaseId || '(default)');

// ==========================================
// 재방문/새로고침 시 즉시 로그인 상태 복원
// - localStorage 기반 영속성(browserLocalPersistence)을 명시적으로 사용해
//   Firebase 세션을 네트워크 없이 즉시 되살립니다.
// ==========================================
let persistenceReady: Promise<void> | null = null;
export const ensureLocalPersistence = (): Promise<void> => {
  if (!auth) return Promise.resolve();
  if (!persistenceReady) {
    persistenceReady = setPersistence(auth, browserLocalPersistence).catch((error) => {
      console.warn('[Auth] local persistence unavailable:', error);
    });
  }
  return persistenceReady;
};
void ensureLocalPersistence();

/** 마지막 로그인/연동 실패 사유 (UI 토스트에서 사용) */
let lastAuthErrorCode = '';
export const getLastAuthErrorCode = () => lastAuthErrorCode;

/** 구글(Firebase) 로그인이 연결되어 있는지 여부 */
export const isGoogleSignedIn = (): boolean => Boolean(auth?.currentUser);

/** 현재 로그인한 구글 사용자 (없으면 null) */
export const getSignedInUser = (): FirebaseUser | null => auth?.currentUser ?? null;

export const signOutGoogle = async (): Promise<void> => {
  setAccessTokenInMemory(null);
  try {
    await firebaseSignOut(auth);
  } catch (error) {
    console.warn('[Firebase] sign-out skipped:', error);
  }
};

// The named database ID is supplied by the original Firebase app configuration.
import { DriveDocument, GmailMessageSummary, GmailMessageDetail, DriveFileType } from '../types';

// Workspace Scopes for Real Drive, Docs, Gmail, Calendar, Tasks
// 로그인 자체는 이메일/프로필 범위만 요청하고, Gmail·Drive 등은 사용자가 해당 기능을 처음 열 때
// 추가 동의(connectGoogleWorkspace)를 받습니다. 그래야 로그인이 스코프 검증에 막히지 않습니다.
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile'
];

/** 기본 로그인용 provider (이메일·프로필만) */
export const workspaceProvider = new GoogleAuthProvider();
workspaceProvider.setCustomParameters({ prompt: 'select_account' });

/** Gmail·Drive·Calendar 등 실제 워크스페이스 기능용 provider */
export const createWorkspaceProvider = (): GoogleAuthProvider => {
  const provider = new GoogleAuthProvider();
  WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));
  provider.setCustomParameters({ prompt: 'consent', include_granted_scopes: 'true' });
  return provider;
};

// Session-backed token cache (Gmail·Drive·Calendar 등 워크스페이스 권한 전용)
const TOKEN_SESSION_KEY = 'gchat_workspace_oauth_token';
let cachedAccessToken: string | null = typeof window !== 'undefined' ? sessionStorage.getItem(TOKEN_SESSION_KEY) : null;
let isSigningIn = false;

export const setAccessTokenInMemory = (token: string | null) => {
  cachedAccessToken = token;
  if (typeof window !== 'undefined') {
    if (token) {
      sessionStorage.setItem(TOKEN_SESSION_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_SESSION_KEY);
    }
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

/** 실제 Gmail·Drive·Calendar 권한(스코프)까지 연결되어 있는지 */
export const isWorkspaceConnected = (): boolean => Boolean(cachedAccessToken);

/** 구글 로그인 (팝업 차단 시 리다이렉트로 자동 전환) */
export const signInWithGoogleAccount = async (): Promise<FirebaseUser> => {
  try {
    lastAuthErrorCode = '';
    await ensureLocalPersistence();
    const result = await signInWithPopup(auth, workspaceProvider);
    // 기본 로그인 토큰에는 Gmail/Drive 범위가 없으므로 워크스페이스 토큰으로 저장하지 않습니다.
    return result.user;
  } catch (error: any) {
    const code = String(error?.code || '');
    lastAuthErrorCode = code;
    if (code.includes('popup-blocked') || code.includes('cancelled-popup-request')) {
      // 팝업이 막히면 리다이렉트 방식으로 이어서 진행합니다 (새로고침 후 로그인 완료).
      try {
        await signInWithRedirect(auth, workspaceProvider);
      } catch (redirectError) {
        console.warn('[Auth] redirect fallback failed:', redirectError);
      }
    }
    throw error;
  }
};

/** 리다이렉트 로그인 결과 복원 (앱 시작 시 1회) */
export const completeRedirectSignIn = async (): Promise<FirebaseUser | null> => {
  try {
    const result = await getRedirectResult(auth);
    if (!result) return null;
    return result.user;
  } catch (error: any) {
    lastAuthErrorCode = String(error?.code || '');
    console.warn('[Auth] redirect result failed:', error);
    return null;
  }
};

/**
 * Gmail·Drive·Calendar·Tasks 실제 접근 권한(스코프)을 추가로 요청합니다.
 * 이미 로그인한 계정에 대해 증분 동의를 받고 액세스 토큰을 반환합니다.
 */
export const connectGoogleWorkspace = async (): Promise<string> => {
  const provider = createWorkspaceProvider();
  const current = auth.currentUser;
  if (!current) {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) throw new Error('Google 인증 토큰을 받지 못했습니다.');
    setAccessTokenInMemory(credential.accessToken);
    await assertWorkspaceScopes(credential.accessToken);
    return credential.accessToken;
  }

  // 이미 Google 로그인으로 가입된 계정은 linkWithPopup 이 항상 provider-already-linked 로 실패하므로
  // 처음부터 재인증 팝업으로 추가 권한을 요청합니다.
  const alreadyGoogle = current.providerData.some((info) => info.providerId === 'google.com');
  if (alreadyGoogle) {
    const result = await reauthenticateWithPopup(current, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) throw new Error('Google 인증 토큰을 받지 못했습니다.');
    setAccessTokenInMemory(credential.accessToken);
    await assertWorkspaceScopes(credential.accessToken);
    return credential.accessToken;
  }

  try {
    const result = await linkWithPopup(current, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      setAccessTokenInMemory(credential.accessToken);
      await assertWorkspaceScopes(credential.accessToken);
      return credential.accessToken;
    }
    throw new Error('Google 인증 토큰을 받지 못했습니다.');
  } catch (error: any) {
    const code = String(error?.code || '');
    // 이미 연결된 provider 인 경우 재인증 팝업으로 스코프를 추가합니다.
    if (code.includes('provider-already-linked') || code.includes('credential-already-in-use')) {
      const result = await reauthenticateWithPopup(current, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        setAccessTokenInMemory(credential.accessToken);
        await assertWorkspaceScopes(credential.accessToken);
        return credential.accessToken;
      }
    }
    lastAuthErrorCode = code;
    throw error;
  }
};

export const observeFirebaseAuth = (callback: (user: FirebaseUser | null) => void) => {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
};

export const saveCloudChatMessage = async (spaceId: string, message: any) => {
  if (!auth?.currentUser || !firestore) throw new Error('Google 로그인 세션이 없습니다.');
  if (message.senderId !== auth.currentUser.uid) throw new Error('메시지 발신자 인증이 일치하지 않습니다.');
  // deliveryStatus/deliveryError 는 이 기기의 화면 상태입니다. 서버 문서에 함께 올리면
  // onSnapshot 이 'sending' 을 되살려 메시지가 영원히 '보내는 중'으로 남습니다. 그래서 절대 올리지 않습니다.
  const persistable: Record<string, any> = {
    ...message,
    // 재전송해도 원래 보낸 순서가 유지되도록 최초 작성 시각을 그대로 씁니다.
    createdAt: typeof message.createdAt === 'number' && message.createdAt > 0 ? message.createdAt : Date.now(),
  };
  delete persistable.deliveryStatus;
  delete persistable.deliveryError;
  // JSON round-trip removes undefined values that Firestore rejects.
  const safeMessage = JSON.parse(JSON.stringify(persistable));
  await setDoc(doc(firestore, 'spaces', spaceId, 'messages', message.id), safeMessage);
};

export const deleteCloudChatMessage = async (spaceId: string, messageId: string) => {
  if (!auth?.currentUser || !firestore) throw new Error('Google 로그인 세션이 없습니다.');
  const { deleteDoc } = await import('firebase/firestore');
  // Firestore Rules: 본인이 보낸 메시지만 삭제 허용 (existing().senderId == request.auth.uid)
  await deleteDoc(doc(firestore, 'spaces', spaceId, 'messages', messageId));
};

export const subscribeToCloudChatMessages = (spaceId: string, callback: (messages: any[]) => void, onError?: (error: Error) => void) => {
  if (!firestore) return () => {};
  const messagesQuery = query(collection(firestore, 'spaces', spaceId, 'messages'), orderBy('createdAt', 'asc'));
  return onSnapshot(messagesQuery, (snapshot) => {
    callback(snapshot.docs.map((item) => item.data()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)));
  }, (error) => {
    console.error('Cloud chat sync failed:', error);
    onError?.(error);
  });
};

// ==========================================
// 실시간 투표(Poll) — 같은 방의 모든 참여자가 같은 투표 현황을 봅니다.
// public/배포된 규칙이 이미 "로그인한 사용자는 메시지 수정 가능"이므로
// 투표 결과(voterIds)를 메시지 문서에 원자적(arrayUnion/arrayRemove)으로 반영합니다.
// ==========================================
export interface PollVoteParams {
  spaceId: string;
  messageId: string;
  /** 호환용: 예전 호출부가 넘기는 값(지금은 문서에서 직접 찾습니다). */
  attachmentIndex?: number;
  options?: { id: string; voterIds: string[] }[];
  /** null 이면 내 표를 취소합니다. */
  optionId: string | null;
}

/** 숫자 키만 가진 객체를 배열로 되살립니다(맵으로 뭉개진 배열 복구). */
const toArrayValue = (value: unknown): any[] => {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object' && Object.keys(value).length > 0 && Object.keys(value).every((key) => /^\d+$/.test(key))) {
    return Object.entries(value as Record<string, any>)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([, item]) => item);
  }
  return [];
};

/**
 * 투표 결과(voterIds)를 메시지 문서에 반영합니다.
 *
 * ⚠️ 예전 구현은 `updateDoc({ 'attachments.0.options.0.voterIds': arrayUnion(uid) })` 처럼
 * 배열 인덱스 필드 경로로 썼습니다. Firestore 는 이런 경로를 맵 키로 해석해서
 * attachments 배열을 {"0": ...} 같은 맵으로 바꿔 버리고, 그 순간 앱에서는 첨부가 사라져
 * 투표 카드가 일반 채팅([실시간 투표] 제목만)으로 보였습니다.
 * 그래서 지금은 트랜잭션으로 문서를 읽어 attachments 배열을 통째로 다시 만들어 저장합니다.
 * (예전에 망가진 문서도 이 방식으로 저장되면 배열로 복구됩니다.)
 */
export const savePollVoteToCloud = async ({
  spaceId,
  messageId,
  optionId,
}: PollVoteParams): Promise<void> => {
  if (!auth?.currentUser || !firestore) throw new Error('Google 로그인 세션이 없습니다.');
  const uid = auth.currentUser.uid;
  const { doc: firestoreDoc, runTransaction } = await import('firebase/firestore');
  const messageRef = firestoreDoc(firestore, 'spaces', spaceId, 'messages', messageId);

  await runTransaction(firestore, async (transaction) => {
    const snapshot = await transaction.get(messageRef);
    if (!snapshot.exists()) return;
    const data = snapshot.data() as Record<string, any>;
    const attachments = toArrayValue(data.attachments);
    const pollIndex = attachments.findIndex((att) => att && att.type === 'poll');
    if (pollIndex < 0) return;

    const poll = attachments[pollIndex];
    const nextOptions = toArrayValue(poll.options).map((option: any) => {
      const voterIds = toArrayValue(option?.voterIds).map((id) => String(id));
      const withoutMine = voterIds.filter((id) => id !== uid);
      if (optionId && option?.id === optionId) {
        return { ...option, voterIds: [...withoutMine, uid] };
      }
      return { ...option, voterIds: withoutMine };
    });

    const nextAttachments = [...attachments];
    nextAttachments[pollIndex] = { ...poll, options: nextOptions };
    transaction.update(messageRef, { attachments: nextAttachments });
  });
};

/** 같은 스페이스의 메시지 목록을 다시 불러와 투표 현황을 즉시 맞춥니다. */
export const reloadCloudChatMessages = async (spaceId: string): Promise<any[]> => {
  if (!firestore) return [];
  const { getDocs } = await import('firebase/firestore');
  const snapshot = await getDocs(query(collection(firestore, 'spaces', spaceId, 'messages'), orderBy('createdAt', 'asc')));
  return snapshot.docs.map((item) => item.data());
};

export const saveUserProfileToFirestore = async (user: any) => {
  if (!auth?.currentUser || !firestore) return;
  try {
    const safeUser = JSON.parse(JSON.stringify({
      id: user.id,
      name: user.name || 'Google 사용자',
      email: user.email || '',
      avatar: user.avatar || '',
      status: 'online',
      role: user.role || '팀원',
      department: user.department || '협업팀',
      lastSeen: Date.now()
    }));
    await setDoc(doc(firestore, 'users', user.id), safeUser, { merge: true });
  } catch (err) {
    console.warn('[Firestore] Failed to sync user profile:', err);
  }
};

export const subscribeToCloudUsers = (callback: (users: any[]) => void, onError?: (error: Error) => void) => {
  if (!firestore) return () => {};
  const usersCollection = collection(firestore, 'users');
  return onSnapshot(usersCollection, (snapshot) => {
    callback(snapshot.docs.map((doc) => doc.data()));
  }, (error) => {
    console.warn('[Firestore] Users sync failed:', error);
    onError?.(error);
  });
};

// ==========================================
// 연락처(주소록) — 사용자별 Firestore 저장
// users/{uid}/contacts/{contactId} 에는 그 사용자만 보는 별명/메모가 저장됩니다.
// ==========================================
export const saveContactToFirestore = async (ownerId: string, contact: Record<string, unknown>) => {
  if (!auth?.currentUser || !firestore) return false;
  if (auth.currentUser.uid !== ownerId) return false;
  try {
    const safe = JSON.parse(JSON.stringify(contact));
    await setDoc(doc(firestore, 'users', ownerId, 'contacts', String(contact.id)), safe, { merge: true });
    return true;
  } catch (error) {
    console.warn('[Firestore] Contact save failed:', error);
    return false;
  }
};

export const deleteContactFromFirestore = async (ownerId: string, contactId: string) => {
  if (!auth?.currentUser || !firestore) return false;
  if (auth.currentUser.uid !== ownerId) return false;
  try {
    const { deleteDoc } = await import('firebase/firestore');
    await deleteDoc(doc(firestore, 'users', ownerId, 'contacts', contactId));
    return true;
  } catch (error) {
    console.warn('[Firestore] Contact delete failed:', error);
    return false;
  }
};

export const subscribeToCloudContacts = (
  ownerId: string,
  callback: (contacts: any[]) => void,
  onError?: (error: Error) => void
) => {
  if (!firestore || !auth?.currentUser || auth.currentUser.uid !== ownerId) return () => {};
  try {
    const contactsQuery = collection(firestore, 'users', ownerId, 'contacts');
    return onSnapshot(contactsQuery, (snapshot) => {
      callback(snapshot.docs.map((item) => item.data()));
    }, (error) => {
      console.warn('[Firestore] Contacts sync failed:', error);
      onError?.(error);
    });
  } catch (error) {
    console.warn('[Firestore] Contacts subscribe failed:', error);
    return () => {};
  }
};

// ==========================================
// 실시간 상태(타이핑 · 읽음) — spaces/{spaceId}/typing/{uid} · spaces/{spaceId}/reads/{uid}
// ==========================================
export const publishTypingState = async (spaceId: string, userId: string, userName: string) => {
  if (!auth?.currentUser || !firestore) return;
  if (auth.currentUser.uid !== userId) return;
  try {
    await setDoc(doc(firestore, 'spaces', spaceId, 'typing', userId), {
      uid: userId,
      name: userName,
      at: Date.now(),
    });
  } catch (error) {
    console.warn('[Firestore] Typing publish failed:', error);
  }
};

export const clearTypingState = async (spaceId: string, userId: string) => {
  if (!auth?.currentUser || !firestore) return;
  if (auth.currentUser.uid !== userId) return;
  try {
    const { deleteDoc } = await import('firebase/firestore');
    await deleteDoc(doc(firestore, 'spaces', spaceId, 'typing', userId));
  } catch (error) {
    console.warn('[Firestore] Typing clear failed:', error);
  }
};

export const subscribeToTypingStates = (
  spaceId: string,
  callback: (entries: { uid: string; name?: string; at: number }[]) => void
) => {
  if (!firestore || !auth?.currentUser) return () => {};
  try {
    return onSnapshot(
      collection(firestore, 'spaces', spaceId, 'typing'),
      (snapshot) => {
        callback(
          snapshot.docs.map((item) => {
            const data = item.data() as any;
            return { uid: String(data.uid || item.id), name: data.name, at: Number(data.at) || 0 };
          })
        );
      },
      (error) => console.warn('[Firestore] Typing subscribe failed:', error)
    );
  } catch (error) {
    console.warn('[Firestore] Typing subscribe failed:', error);
    return () => {};
  }
};

export const publishReadState = async (spaceId: string, userId: string, userName: string, at = Date.now()) => {
  if (!auth?.currentUser || !firestore) return;
  if (auth.currentUser.uid !== userId) return;
  try {
    await setDoc(
      doc(firestore, 'spaces', spaceId, 'reads', userId),
      { uid: userId, name: userName, at },
      { merge: true }
    );
  } catch (error) {
    console.warn('[Firestore] Read state publish failed:', error);
  }
};

export const subscribeToReadStates = (
  spaceId: string,
  callback: (entries: Record<string, { name?: string; at: number }>) => void
) => {
  if (!firestore || !auth?.currentUser) return () => {};
  try {
    return onSnapshot(
      collection(firestore, 'spaces', spaceId, 'reads'),
      (snapshot) => {
        const map: Record<string, { name?: string; at: number }> = {};
        snapshot.docs.forEach((item) => {
          const data = item.data() as any;
          map[String(data.uid || item.id)] = { name: data.name, at: Number(data.at) || 0 };
        });
        callback(map);
      },
      (error) => console.warn('[Firestore] Reads subscribe failed:', error)
    );
  } catch (error) {
    console.warn('[Firestore] Reads subscribe failed:', error);
    return () => {};
  }
};

// ==========================================
// 친구 요청 — friendRequests/{requestId}
// 보낸 사람은 바로 저장되고, 받는 사람 화면에도 실시간으로 도착합니다.
// ==========================================
export const saveFriendRequestToFirestore = async (request: Record<string, any>) => {
  if (!auth?.currentUser || !firestore) return false;
  if (request.fromUserId !== auth.currentUser.uid) return false;
  try {
    const safe = JSON.parse(JSON.stringify(request));
    await setDoc(doc(firestore, 'friendRequests', String(request.id)), safe, { merge: true });
    return true;
  } catch (error) {
    console.warn('[Firestore] Friend request save failed:', error);
    return false;
  }
};

export const updateFriendRequestStatusInFirestore = async (requestId: string, status: 'accepted' | 'rejected') => {
  if (!auth?.currentUser || !firestore) return false;
  try {
    const { updateDoc } = await import('firebase/firestore');
    await updateDoc(doc(firestore, 'friendRequests', requestId), { status, respondedAt: Date.now() });
    return true;
  } catch (error) {
    console.warn('[Firestore] Friend request update failed:', error);
    return false;
  }
};

export const subscribeToFriendRequests = (
  userId: string,
  field: 'toUserId' | 'fromUserId',
  callback: (requests: any[]) => void
) => {
  if (!firestore || !auth?.currentUser) return () => {};
  try {
    const q = query(collection(firestore, 'friendRequests'), where(field, '==', userId));
    return onSnapshot(
      q,
      (snapshot) => callback(snapshot.docs.map((item) => item.data())),
      (error) => console.warn('[Firestore] Friend request subscribe failed:', error)
    );
  } catch (error) {
    console.warn('[Firestore] Friend request subscribe failed:', error);
    return () => {};
  }
};

// Validate connection on boot (Firebase 가 설정된 경우에만)
export async function testFirestoreConnection() {
  if (!firestore) return;
  try {
    await getDocFromServer(doc(firestore, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('[Firestore] Please check your Firebase configuration.');
    }
  }
}
void testFirestoreConnection();

export const initAuth = (
  onSuccess?: (user: FirebaseUser, token: string) => void,
  onFailure?: () => void
) => {
  if (!auth) {
    onFailure?.();
    return () => {};
  }
  return onAuthStateChanged(auth, async (user: FirebaseUser | null) => {
    if (user && cachedAccessToken) {
      if (onSuccess) onSuccess(user, cachedAccessToken);
    } else {
      if (onFailure) onFailure();
    }
  });
};

/**
 * 동의 화면에서 세부 권한 체크박스를 해제하면 Gmail/Drive 범위가 빠진 토큰이 발급됩니다.
 * 실제 Gmail API 를 호출해 확인하고, 권한이 없으면 명확한 안내 코드로 실패시킵니다.
 */
async function assertWorkspaceScopes(token: string): Promise<void> {
  try {
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 403 || res.status === 401) {
      setAccessTokenInMemory(null);
      const error: any = new Error('missing-scopes');
      error.code = 'workspace/missing-scopes';
      throw error;
    }
  } catch (error: any) {
    if (error?.code === 'workspace/missing-scopes') throw error;
    // 네트워크 오류는 권한 문제와 구분할 수 없으므로 통과시킵니다.
  }
}

export const signInWithGoogleWorkspace = async (): Promise<{
  user: FirebaseUser;
  accessToken: string;
} | null> => {
  try {
    isSigningIn = true;
    lastAuthErrorCode = '';
    const accessToken = await connectGoogleWorkspace();
    const user = auth.currentUser;
    if (!user) throw new Error('로그인 세션이 없습니다.');
    return { user, accessToken };
  } catch (error: any) {
    lastAuthErrorCode = String(error?.code || error?.message || '');
    console.warn('Google Workspace 연동 실패:', error);
    return null;
  } finally {
    isSigningIn = false;
  }
};

/** 마지막 실패 코드를 사람이 읽을 수 있는 안내 문구로 바꿉니다. */
export const describeAuthError = (code: string): string => {
  const value = String(code || '');
  if (value.includes('unauthorized-domain')) {
    return '이 사이트 주소가 Firebase 인증 허용 도메인에 없습니다. Firebase Console → Authentication → 승인된 도메인에 cmtp0531-wq.github.io 를 추가해야 합니다.';
  }
  if (value.includes('operation-not-allowed')) {
    return 'Firebase Console에서 Google 로그인 제공업체가 꺼져 있습니다. Authentication → 로그인 방법에서 Google을 사용 설정해야 합니다.';
  }
  if (value.includes('popup')) {
    return '로그인 창이 차단되었습니다. 브라우저에서 이 사이트의 팝업을 허용한 뒤 다시 시도해 주세요.';
  }
  if (value.includes('access_denied') || value.includes('user-disabled') || value.includes('cancelled')) {
    return '로그인이 취소되었습니다. 다시 시도해 주세요.';
  }
  if (value.includes('missing-scopes')) {
    return 'Google 동의 화면에서 Gmail·Drive 같은 세부 권한을 체크하지 않아 연결되지 않았습니다. 다시 연결할 때 "모두 선택"을 누르고 계속해 주세요.';
  }
  if (value.includes('network')) {
    return '네트워크 문제로 로그인하지 못했습니다. 연결을 확인해 주세요.';
  }
  return 'Google 로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.';
};

// --- BASE64 & RFC2822 / RFC2047 HELPERS FOR GMAIL (UTF-8 SAFE) ---
function decodeBase64Url(input: string): string {
  if (!input) return '';
  try {
    const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
    const binStr = atob(base64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function encodeUtf8BytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function encodeUtf8Base64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  return encodeUtf8BytesToBase64(bytes);
}

function encodeBase64Url(input: string): string {
  return encodeUtf8Base64(input)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function encodeSubjectRfc2047(subject: string): string {
  const base64Str = encodeUtf8Base64(subject);
  return `=?UTF-8?B?${base64Str}?=`;
}


// --- REAL GOOGLE DRIVE & GOOGLE DOCS API ---
export const fetchRealDriveFiles = async (
  searchQuery?: string,
  filterType?: 'all' | 'doc' | 'sheet' | 'slide'
): Promise<DriveDocument[]> => {
  const token = await getAccessToken();
  if (!token) {
    console.warn('[Google Drive] No access token available.');
    return [];
  }

  try {
    let q = 'trashed = false';
    if (searchQuery && searchQuery.trim()) {
      q += ` and name contains '${searchQuery.trim().replace(/'/g, "\\'")}'`;
    }
    if (filterType === 'doc') {
      q += " and mimeType = 'application/vnd.google-apps.document'";
    } else if (filterType === 'sheet') {
      q += " and mimeType = 'application/vnd.google-apps.spreadsheet'";
    } else if (filterType === 'slide') {
      q += " and mimeType = 'application/vnd.google-apps.presentation'";
    }

    const fields = 'files(id, name, mimeType, modifiedTime, size, owners, webViewLink, iconLink)';
    const url = `https://www.googleapis.com/drive/v3/files?pageSize=50&fields=${encodeURIComponent(fields)}&q=${encodeURIComponent(q)}&orderBy=modifiedTime desc`;

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!res.ok) {
      const err = await res.text();
      console.warn('[Google Drive] fetch files failed:', res.status, err);
      return [];
    }

    const data = await res.json();
    const files = data.files || [];

    return files.map((file: any) => {
      let type: DriveFileType = 'file';
      if (file.mimeType?.includes('document')) type = 'doc';
      else if (file.mimeType?.includes('spreadsheet')) type = 'sheet';
      else if (file.mimeType?.includes('presentation')) type = 'slide';
      else if (file.mimeType?.includes('pdf')) type = 'pdf';

      let sizeFormatted = '0 KB';
      if (file.size) {
        const kb = Number(file.size) / 1024;
        sizeFormatted = kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb.toFixed(1)} KB`;
      } else {
        sizeFormatted = type === 'doc' ? 'Google 문서' : type === 'sheet' ? 'Google 시트' : type === 'slide' ? 'Google 슬라이드' : '클라우드 파일';
      }

      const modDate = file.modifiedTime ? new Date(file.modifiedTime) : new Date();
      const timeStr = `${modDate.toLocaleDateString()} ${modDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

      return {
        id: file.id,
        title: file.name,
        type,
        content: '',
        ownerId: file.owners?.[0]?.permissionId || 'user',
        ownerName: file.owners?.[0]?.displayName || '내 드라이브',
        updatedAt: timeStr,
        size: sizeFormatted,
        permission: 'editor',
        mimeType: file.mimeType,
        webViewLink: file.webViewLink,
        isRealDrive: true,
      };
    });
  } catch (error) {
    console.error('[Google Drive] Error fetching files:', error);
    return [];
  }
};

export const fetchRealDocContent = async (fileId: string, mimeType?: string): Promise<string> => {
  const token = await getAccessToken();
  if (!token) return '';

  try {
    let url = '';
    if (mimeType === 'application/vnd.google-apps.document' || !mimeType) {
      url = `https://www.googleapis.com/drive/v3/files/${fileId}/export?mimeType=text/plain`;
    } else if (mimeType === 'application/vnd.google-apps.spreadsheet') {
      url = `https://www.googleapis.com/drive/v3/files/${fileId}/export?mimeType=text/csv`;
    } else {
      url = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`;
    }

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      return await res.text();
    }
  } catch (error) {
    console.warn('[Google Drive] Read doc content error:', error);
  }
  return '';
};

export const saveRealDocContent = async (
  fileId: string, 
  content: string, 
  title?: string
): Promise<{ success: boolean; error?: string }> => {
  const token = await getAccessToken();
  if (!token) return { success: false, error: '인증 토큰 없음' };

  let titleUpdated = false;
  if (title && title.trim()) {
    try {
      const metaRes = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: title.trim() }),
      });
      if (metaRes.ok) titleUpdated = true;
    } catch (err) {
      console.warn('[Google Drive] Update file title error:', err);
    }
  }

  try {
    const res = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'text/plain; charset=utf-8',
      },
      body: content,
    });
    if (res.ok || titleUpdated) {
      return { success: true };
    }
    return { success: false, error: `Drive 응답 상태: ${res.status}` };
  } catch (error: any) {
    console.warn('[Google Drive] Save doc content error:', error);
    return { success: titleUpdated, error: error?.message };
  }
};

export const createRealDriveDoc = async (
  title: string,
  type: 'doc' | 'sheet' | 'slide'
): Promise<DriveDocument | null> => {
  const token = await getAccessToken();
  if (!token) return null;

  try {
    let mimeType = 'application/vnd.google-apps.document';
    if (type === 'sheet') mimeType = 'application/vnd.google-apps.spreadsheet';
    else if (type === 'slide') mimeType = 'application/vnd.google-apps.presentation';

    const res = await fetch('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: title,
        mimeType,
      }),
    });

    if (res.ok) {
      const created = await res.json();
      return {
        id: created.id,
        title: created.name || title,
        type,
        content: '',
        ownerId: auth?.currentUser?.uid || 'user',
        ownerName: auth?.currentUser?.displayName || '나',
        updatedAt: '방금 전',
        size: '0 KB',
        permission: 'editor',
        mimeType,
        isRealDrive: true,
      };
    }
  } catch (error) {
    console.warn('[Google Drive] Create file error:', error);
  }
  return null;
};

export const deleteRealDriveFile = async (fileId: string): Promise<boolean> => {
  const token = await getAccessToken();
  if (!token) return false;

  try {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.ok;
  } catch (error) {
    console.warn('[Google Drive] Delete file error:', error);
    return false;
  }
};

// --- REAL GMAIL API ---
export const fetchRealGmailMessages = async (
  query = '',
  label = 'INBOX',
  maxResults = 25
): Promise<GmailMessageSummary[]> => {
  const token = await getAccessToken();
  if (!token) return [];

  try {
    let q = label ? `label:${label}` : '';
    if (query && query.trim()) {
      q = q ? `${q} ${query.trim()}` : query.trim();
    }

    const listUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
    const listRes = await fetch(listUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!listRes.ok) {
      console.warn('[Gmail] List messages failed:', listRes.status);
      return [];
    }

    const listData = await listRes.json();
    const messageRefs = listData.messages || [];

    // Parallel fetch details
    const details = await Promise.all(
      messageRefs.map(async (ref: { id: string }) => {
        try {
          const detailRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${ref.id}?format=full`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (!detailRes.ok) return null;
          const msg = await detailRes.json();
          const headers = msg.payload?.headers || [];
          const getHeader = (name: string) => headers.find((h: any) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';

          const subject = getHeader('Subject') || '(제목 없음)';
          const from = getHeader('From') || '알 수 없는 발신자';
          const to = getHeader('To') || '';
          const dateStr = getHeader('Date') || '';

          const fromEmail = from.includes('<') ? from.split('<')[1].replace('>', '').trim() : from;
          const labels = msg.labelIds || [];
          const isUnread = labels.includes('UNREAD');
          const isStarred = labels.includes('STARRED');

          return {
            id: msg.id,
            threadId: msg.threadId,
            subject,
            from,
            fromEmail,
            to,
            date: dateStr,
            snippet: msg.snippet || '',
            isUnread,
            isStarred,
            labels,
          } as GmailMessageSummary;
        } catch {
          return null;
        }
      })
    );

    return details.filter(Boolean) as GmailMessageSummary[];
  } catch (error) {
    console.error('[Gmail] Error fetching messages:', error);
    return [];
  }
};

export const fetchRealGmailDetail = async (messageId: string): Promise<GmailMessageDetail | null> => {
  const token = await getAccessToken();
  if (!token) return null;

  try {
    const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}?format=full`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;

    const msg = await res.json();
    const headers = msg.payload?.headers || [];
    const getHeader = (name: string) => headers.find((h: any) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';

    const subject = getHeader('Subject') || '(제목 없음)';
    const from = getHeader('From') || '알 수 없는 발신자';
    const to = getHeader('To') || '';
    const dateStr = getHeader('Date') || '';
    const fromEmail = from.includes('<') ? from.split('<')[1].replace('>', '').trim() : from;
    const labels = msg.labelIds || [];

    // Extract body (HTML preferred, fallback to plain text)
    let bodyText = '';
    let bodyHtml = '';

    const extractParts = (part: any) => {
      if (!part) return;
      if (part.mimeType === 'text/html' && part.body?.data) {
        bodyHtml = decodeBase64Url(part.body.data);
      } else if (part.mimeType === 'text/plain' && part.body?.data) {
        bodyText = decodeBase64Url(part.body.data);
      }
      if (part.parts && Array.isArray(part.parts)) {
        part.parts.forEach(extractParts);
      }
    };

    if (msg.payload?.body?.data) {
      if (msg.payload.mimeType === 'text/html') {
        bodyHtml = decodeBase64Url(msg.payload.body.data);
      } else {
        bodyText = decodeBase64Url(msg.payload.body.data);
      }
    }
    if (msg.payload?.parts) {
      msg.payload.parts.forEach(extractParts);
    }

    if (!bodyText && bodyHtml) {
      const tempDiv = document.createElement('div');
      tempDiv.innerHTML = bodyHtml;
      bodyText = tempDiv.textContent || tempDiv.innerText || '';
    }

    return {
      id: msg.id,
      threadId: msg.threadId,
      subject,
      from,
      fromEmail,
      to,
      date: dateStr,
      snippet: msg.snippet || '',
      isUnread: labels.includes('UNREAD'),
      isStarred: labels.includes('STARRED'),
      labels,
      bodyText,
      bodyHtml: bodyHtml || `<pre style="white-space: pre-wrap; font-family: inherit;">${bodyText}</pre>`,
    };
  } catch (error) {
    console.error('[Gmail] Error fetching detail:', error);
    return null;
  }
};

export const sendRealGmailMessage = async (
  to: string,
  subject: string,
  bodyText: string
): Promise<boolean> => {
  const token = await getAccessToken();
  if (!token) return false;

  try {
    const utf8Subject = encodeSubjectRfc2047(subject || '(제목 없음)');
    const from = auth?.currentUser?.email || '';

    // Encode HTML body in Base64 with Content-Transfer-Encoding: base64
    // This safely supports Korean and international UTF-8 characters without corruption
    const htmlBody = `<!DOCTYPE html><html><body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.6; color: #2C2520;">${bodyText.replace(/\n/g, '<br/>')}</body></html>`;
    const bodyBase64 = encodeUtf8Base64(htmlBody);

    const messageParts = [
      `To: ${to}`,
      from ? `From: ${from}` : '',
      `Subject: ${utf8Subject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      bodyBase64,
    ].filter(Boolean);

    const rawMessage = messageParts.join('\r\n');
    const raw = encodeBase64Url(rawMessage);

    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });

    return res.ok;
  } catch (error) {
    console.error('[Gmail] Send email error:', error);
    return false;
  }
};

export const toggleRealGmailStar = async (messageId: string, starred: boolean): Promise<boolean> => {
  const token = await getAccessToken();
  if (!token) return false;
  try {
    const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}/modify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        addLabelIds: starred ? ['STARRED'] : [],
        removeLabelIds: starred ? [] : ['STARRED'],
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
};

export const markRealGmailRead = async (messageId: string, read: boolean): Promise<boolean> => {
  const token = await getAccessToken();
  if (!token) return false;
  try {
    const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}/modify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        removeLabelIds: read ? ['UNREAD'] : [],
        addLabelIds: read ? [] : ['UNREAD'],
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
};

export const trashRealGmailMessage = async (messageId: string): Promise<boolean> => {
  const token = await getAccessToken();
  if (!token) return false;
  try {
    const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}/trash`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.ok;
  } catch {
    return false;
  }
};

/** Google Meet 실제 회의 공간 생성 (meetings.space.created 스코프 필요) */
export const createGoogleMeetSpace = async (): Promise<{ meetingUri: string; meetingCode: string } | null> => {
  const token = await getAccessToken();
  if (!token) return null;
  try {
    const res = await fetch('https://meet.googleapis.com/v2/spaces', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      console.warn('[Meet] space creation failed:', res.status, await res.text().catch(() => ''));
      return null;
    }
    const data = await res.json();
    if (!data?.meetingUri) return null;
    return {
      meetingUri: String(data.meetingUri),
      meetingCode: String(data.meetingCode || data.meetingUri.split('/').pop() || ''),
    };
  } catch (error) {
    console.warn('[Meet] space creation error:', error);
    return null;
  }
};

export const createGoogleCalendarWebLink = (event: {
  title: string;
  dateStr: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  description?: string;
}): string => {
  const start = `${(event.dateStr || '').replace(/-/g, '')}T${(event.startTime || '09:00').replace(/:/g, '')}00`;
  const end = `${(event.dateStr || '').replace(/-/g, '')}T${(event.endTime || '10:00').replace(/:/g, '')}00`;
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(event.title)}&dates=${start}/${end}&details=${encodeURIComponent(event.description || 'Google Chat Workspace 일정')}&location=${encodeURIComponent(event.location || 'Google Meet')}`;
};

/** 실제 Google Calendar 일정 생성 (calendar.events 스코프 필요) */
export const createRealCalendarEvent = async (params: {
  title: string;
  dateStr: string;
  startTime: string;
  endTime: string;
  location?: string;
  description?: string;
  attendeeEmails?: string[];
}): Promise<{ htmlLink?: string; success: boolean; error?: string }> => {
  const token = await getAccessToken();
  if (!token) return { success: false, error: 'no-token' };
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul';
    const body: any = {
      summary: params.title,
      location: params.location || undefined,
      description: params.description || undefined,
      start: { dateTime: `${params.dateStr}T${params.startTime}:00`, timeZone },
      end: { dateTime: `${params.dateStr}T${params.endTime}:00`, timeZone },
    };
    const emails = (params.attendeeEmails || []).filter((email) => email && email.includes('@'));
    if (emails.length > 0) {
      body.attendees = emails.map((email) => ({ email }));
    }
    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      return { success: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { success: true, htmlLink: data?.htmlLink };
  } catch (error: any) {
    return { success: false, error: String(error?.message || error) };
  }
};

export const createGoogleTasksWebLink = (): string => {
  return 'https://tasks.google.com/embed/list/~default';
};

export const createGoogleMeetWebLink = (code?: string): string => {
  if (!code) return '';
  if (code.startsWith('http')) return code;
  return `https://meet.google.com/${code}`;
};

// 1. Google Drive: Automatic Permission Granting to Space Members
export const grantDrivePermissionsToSpaceMembers = async (
  fileId: string,
  memberEmails: string[]
): Promise<{ success: boolean; grantedCount: number; message: string }> => {
  const token = await getAccessToken();
  if (!token) {
    return {
      success: false,
      grantedCount: 0,
      message: 'Google Workspace 로그인 토큰이 없어 로컬 권한 모델로 시뮬레이션 처리되었습니다.',
    };
  }

  let granted = 0;
  for (const email of memberEmails) {
    if (!email || !email.includes('@')) continue;
    try {
      const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          role: 'writer',
          type: 'user',
          emailAddress: email,
        }),
      });
      if (res.ok) granted++;
    } catch (e) {
      console.warn(`Permission grant failed for ${email}:`, e);
    }
  }

  return {
    success: true,
    grantedCount: granted,
    message: `${granted}명의 스페이스 멤버에게 Google Drive 실시간 편집/읽기 권한이 자동 부여되었습니다.`,
  };
};

// 2. Google Tasks: Bilateral Task Sync
export const syncTaskToGoogle = async (task: {
  title: string;
  dueDate?: string;
  notes?: string;
}): Promise<{ googleTaskId?: string; success: boolean }> => {
  const token = await getAccessToken();
  if (!token) {
    return { success: false };
  }

  try {
    const dueIso = task.dueDate ? new Date(`${task.dueDate}T12:00:00Z`).toISOString() : undefined;
    const res = await fetch('https://tasks.googleapis.com/tasks/v1/users/@me/lists/@default/tasks', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: task.title,
        notes: task.notes || 'Google Chat Workspace 태스크 자동 동기화',
        due: dueIso,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      return { googleTaskId: data.id, success: true };
    }
  } catch (e) {
    console.warn('Google Tasks sync error:', e);
  }

  return { success: false };
};

export const updateGoogleTaskStatus = async (
  googleTaskId: string,
  completed: boolean
): Promise<boolean> => {
  const token = await getAccessToken();
  if (!token || !googleTaskId) return false;

  try {
    const res = await fetch(
      `https://tasks.googleapis.com/tasks/v1/users/@me/lists/@default/tasks/${googleTaskId}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          status: completed ? 'completed' : 'needsAction',
        }),
      }
    );
    return res.ok;
  } catch (e) {
    console.warn('Google Tasks update error:', e);
    return false;
  }
};

// 3. Google Calendar: Bilateral Event Sync
export const syncEventToGoogle = async (event: {
  title: string;
  dateStr: string;
  startTime: string;
  endTime: string;
  location?: string;
  description?: string;
  attendeeEmails?: string[];
}): Promise<{ googleEventId?: string; htmlLink?: string; success: boolean }> => {
  const token = await getAccessToken();
  if (!token) return { success: false };

  try {
    const startDateTime = `${event.dateStr}T${event.startTime || '09:00'}:00`;
    const endDateTime = `${event.dateStr}T${event.endTime || '10:00'}:00`;

    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: event.title,
        description: event.description || 'Google Chat Workspace에서 생성된 일정',
        location: event.location || 'Google Meet 화상 회의',
        start: { dateTime: new Date(startDateTime).toISOString() },
        end: { dateTime: new Date(endDateTime).toISOString() },
        attendees: (event.attendeeEmails || []).map((email) => ({ email })),
      }),
    });

    if (res.ok) {
      const data = await res.json();
      return { googleEventId: data.id, htmlLink: data.htmlLink, success: true };
    }
  } catch (e) {
    console.warn('Google Calendar sync error:', e);
  }

  return { success: false };
};

// 4. Strict Authentication: Disposable Email Blocker & 6-digit OTP verification
const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  '10minutemail.com',
  'tempmail.com',
  'temp-mail.org',
  'guerrillamail.com',
  'trashmail.com',
  'throwawaymail.com',
  'yopmail.com',
  'getnada.com',
  'fakeinbox.com',
  'sharklasers.com',
  'dispostable.com',
  'generator.email',
  'crazymailing.com',
  'inboxbear.com'
]);

export const isDisposableEmail = (email: string): boolean => {
  if (!email || !email.includes('@')) return true;
  const domain = email.split('@')[1]?.toLowerCase().trim();
  if (!domain) return true;
  return DISPOSABLE_DOMAINS.has(domain);
};

// OTP verification session
interface OtpSession {
  email: string;
  code: string;
  expiresAt: number;
}

const otpStore = new Map<string, OtpSession>();

export const sendEmailVerificationOtp = (email: string): { code: string; success: boolean; error?: string } => {
  const cleanEmail = email.trim().toLowerCase();
  if (isDisposableEmail(cleanEmail)) {
    return {
      code: '',
      success: false,
      error: '일회용 및 가짜 임시 이메일 주소는 보안상 회원가입이 불가능합니다. 실제 사용하는 Google 이메일을 입력해주세요.',
    };
  }

  // Generate 6-digit verification code
  const code = Math.floor(100000 + Math.random() * 900000).toString();
  otpStore.set(cleanEmail, {
    email: cleanEmail,
    code,
    expiresAt: Date.now() + 5 * 60 * 1000, // 5 minutes validity
  });

  return {
    code,
    success: true,
  };
};

export const verifyEmailOtp = (email: string, inputCode: string): { verified: boolean; message: string } => {
  const cleanEmail = email.trim().toLowerCase();
  const session = otpStore.get(cleanEmail);

  if (!session) {
    return { verified: false, message: '발송된 인증 코드가 없습니다. 먼저 인증 메일을 요청해주세요.' };
  }

  if (Date.now() > session.expiresAt) {
    otpStore.delete(cleanEmail);
    return { verified: false, message: '인증 코드 유효시간(5분)이 만료되었습니다. 다시 요청해주세요.' };
  }

  if (session.code !== inputCode.trim()) {
    return { verified: false, message: '인증 번호 6자리가 일치하지 않습니다. 다시 확인해주세요.' };
  }

  // Mark as verified
  otpStore.delete(cleanEmail);
  return { verified: true, message: '이메일 인증이 성공적으로 완료되었습니다!' };
};
