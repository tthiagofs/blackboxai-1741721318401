// Serviço de Autenticação
import { auth, db } from '../config/firebase.js';
import { 
    signInWithEmailAndPassword,
    signOut,
    onAuthStateChanged,
    createUserWithEmailAndPassword
} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js';
import { 
    doc, 
    getDoc, 
    setDoc,
    updateDoc,
    serverTimestamp 
} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';

export class AuthService {
    constructor() {
        this.currentUser = null;
        this.initAuthListener();
    }

    // Listener de estado de autenticação
    initAuthListener() {
        onAuthStateChanged(auth, async (user) => {
            if (user) {
                console.log('✅ Usuário autenticado:', user.email);
                console.log('🔍 UID:', user.uid);
                
                // Buscar dados do usuário no Firestore
                try {
                    let userData = await this.getUserData(user.uid);
                    if (!userData) {
                        userData = await this.ensureUserDocument(user);
                    }
                    console.log('👤 Dados do usuário carregados:', userData);
                    this.currentUser = { ...user, ...userData };
                    
                    // Atualizar último login
                    await this.updateLastLogin(user.uid);
                } catch (error) {
                    console.error('❌ Erro ao carregar dados do usuário:', error);
                }
            } else {
                console.log('⚠️ Usuário não autenticado - SESSION PERDIDA');
                console.trace('Stack trace do logout:');
                this.currentUser = null;
            }
        });
    }

    // Login com email e senha
    async login(email, password) {
        try {
            const userCredential = await signInWithEmailAndPassword(auth, email, password);
            const user = userCredential.user;
            
            console.log('✅ Login realizado com sucesso!', user.email);
            
            // Buscar dados completos do usuário (auto-provisiona se criado direto no Firebase Auth)
            let userData = await this.getUserData(user.uid);
            if (!userData) {
                userData = await this.ensureUserDocument(user);
            }
            
            // Verificar se conta está ativa
            if (userData && userData.isActive === false) {
                await this.logout();
                throw new Error('Conta desativada. Entre em contato com o administrador.');
            }
            
            return { success: true, user: userData };
        } catch (error) {
            console.error('❌ Erro no login:', error);
            
            let errorMessage = 'Erro ao fazer login. Tente novamente.';
            
            switch (error.code) {
                case 'auth/invalid-email':
                    errorMessage = 'Email inválido.';
                    break;
                case 'auth/user-disabled':
                    errorMessage = 'Usuário desabilitado.';
                    break;
                case 'auth/user-not-found':
                    errorMessage = 'Usuário não encontrado.';
                    break;
                case 'auth/wrong-password':
                    errorMessage = 'Senha incorreta.';
                    break;
                case 'auth/invalid-credential':
                    errorMessage = 'Email ou senha incorretos.';
                    break;
            }
            
            return { success: false, error: errorMessage };
        }
    }

    // Criar novo usuário (via convite)
    async createUser(email, password, userData) {
        try {
            // Criar usuário no Firebase Auth
            const userCredential = await createUserWithEmailAndPassword(auth, email, password);
            const user = userCredential.user;
            
            console.log('✅ Usuário criado no Firebase Auth:', user.email);
            
            // Criar documento do usuário no Firestore
            await setDoc(doc(db, 'users', user.uid), {
                name: userData.name,
                email: email,
                profilePhoto: userData.profilePhoto || null,
                role: 'user',
                isActive: true,
                createdAt: serverTimestamp(),
                lastLogin: serverTimestamp()
            });
            
            console.log('✅ Documento do usuário criado no Firestore');
            
            return { success: true, user };
        } catch (error) {
            console.error('❌ Erro ao criar usuário:', error);
            
            let errorMessage = 'Erro ao criar conta. Tente novamente.';
            
            switch (error.code) {
                case 'auth/email-already-in-use':
                    errorMessage = 'Este email já está em uso.';
                    break;
                case 'auth/invalid-email':
                    errorMessage = 'Email inválido.';
                    break;
                case 'auth/weak-password':
                    errorMessage = 'Senha muito fraca. Use pelo menos 6 caracteres.';
                    break;
            }
            
            return { success: false, error: errorMessage };
        }
    }

    // Logout
    async logout() {
        try {
            await signOut(auth);
            this.currentUser = null;
            console.log('✅ Logout realizado com sucesso');
            return { success: true };
        } catch (error) {
            console.error('❌ Erro ao fazer logout:', error);
            return { success: false, error: 'Erro ao fazer logout' };
        }
    }

    // Verificar se usuário está autenticado
    isAuthenticated() {
        const isAuth = auth.currentUser !== null;
        console.log('🔍 isAuthenticated() chamado:', isAuth, 'currentUser:', auth.currentUser?.email || 'null');
        return isAuth;
    }

    // Buscar dados do usuário no Firestore
    async getUserData(uid) {
        try {
            const userDoc = await getDoc(doc(db, 'users', uid));
            
            if (userDoc.exists()) {
                return { uid, ...userDoc.data() };
            } else {
                console.warn('⚠️ Documento do usuário não encontrado no Firestore');
                return null;
            }
        } catch (error) {
            console.error('❌ Erro ao buscar dados do usuário:', error);
            return null;
        }
    }

    // Criar documento do usuário no Firestore caso tenha sido criado direto no Firebase Auth
    async ensureUserDocument(user) {
        try {
            const defaultName = user.displayName || (user.email ? user.email.split('@')[0] : 'Usuário');
            const isAdminEmail = user.email === 'thiagofelipefreire0810@gmail.com';
            const newUserData = {
                name: defaultName,
                email: user.email || '',
                profilePhoto: user.photoURL || null,
                role: isAdminEmail ? 'admin' : 'user',
                isActive: true,
                createdAt: serverTimestamp(),
                lastLogin: serverTimestamp()
            };
            await setDoc(doc(db, 'users', user.uid), newUserData, { merge: true });
            console.log('✅ Documento do usuário criado automaticamente no Firestore:', user.email);
            return { uid: user.uid, ...newUserData };
        } catch (error) {
            console.error('❌ Erro ao criar documento automático do usuário:', error);
            return null;
        }
    }

    // Atualizar último login
    async updateLastLogin(uid) {
        try {
            await setDoc(doc(db, 'users', uid), {
                lastLogin: serverTimestamp()
            }, { merge: true });
        } catch (error) {
            console.error('❌ Erro ao atualizar último login:', error);
        }
    }

    // Obter usuário atual
    getCurrentUser() {
        return this.currentUser;
    }

    // Verificar se é admin
    isAdmin() {
        return this.currentUser && this.currentUser.role === 'admin';
    }

    // Proteger rota (middleware)
    requireAuth(redirectTo = '/login.html') {
        if (!this.isAuthenticated()) {
            console.warn('⚠️ Acesso negado - redirecionando para login');
            window.location.href = redirectTo;
            return false;
        }
        return true;
    }

    // Proteger rota admin
    requireAdmin(redirectTo = '/home.html') {
        if (!this.isAdmin()) {
            console.warn('⚠️ Acesso negado - requer privilégios de admin');
            window.location.href = redirectTo;
            return false;
        }
        return true;
    }
}

// Exportar instância única (singleton)
export const authService = new AuthService();

