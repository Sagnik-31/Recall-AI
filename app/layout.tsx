import './globals.css';
import { AuthSessionGuard } from './auth-session-guard';
export const metadata={title:'RecallAI — Make knowledge stick',description:'Turn study material into focused flashcards, notes and quizzes.'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body><AuthSessionGuard/>{children}</body></html>}
