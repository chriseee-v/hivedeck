// @ts-nocheck
import App from '@/vendor/nerve/src/App';
import { GatewayProvider } from '@/vendor/nerve/src/contexts/GatewayContext';
import { SettingsProvider } from '@/vendor/nerve/src/contexts/SettingsContext';
import { SessionProvider } from '@/vendor/nerve/src/contexts/SessionContext';
import { ChatProvider } from '@/vendor/nerve/src/contexts/ChatContext';
import { QuestionsProvider } from '@/vendor/nerve/src/features/questions/QuestionsContext';

export default function AuthenticatedApp({ onLogout }: { onLogout?: () => void }) {
  return (
    <GatewayProvider>
      <SettingsProvider>
        <SessionProvider>
          <QuestionsProvider>
            <ChatProvider>
              <App onLogout={onLogout} />
            </ChatProvider>
          </QuestionsProvider>
        </SessionProvider>
      </SettingsProvider>
    </GatewayProvider>
  );
}
