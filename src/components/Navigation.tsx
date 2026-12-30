import React from 'react';

export type TabType =
  | 'accueil'
  | 'boutiques'
  | 'boutique_electronique'
  | 'boutique_electrotechnique'
  | 'boutique_informatique'
  | 'solutions'
  | 'bourse'
  | 'profil'
  | 'admin'
  | 'composants';

interface NavigationProps {
  currentTab: TabType;
  isAuthenticated?: boolean;
  investmentsOpen?: boolean;
  onChangeTab: (tab: TabType) => void;
}

export const Navigation: React.FC<NavigationProps> = ({
  currentTab,
  isAuthenticated = false,
  investmentsOpen = true,
  onChangeTab
}) => {
  // Mobile dock matching the clean white navigation: Accueil, Boutiques, Académie, Investissements/Profil
  const tabs = [
    {
      id: 'accueil' as TabType,
      label: 'Accueil',
      icon: 'home'
    },
    {
      id: 'boutiques' as TabType,
      label: 'Boutiques',
      icon: 'storefront'
    },
    {
      id: 'solutions' as TabType,
      label: 'Académie',
      icon: 'school'
    },
    ...(isAuthenticated
      ? [
          {
            id: 'profil' as TabType,
            label: 'Profil',
            icon: 'person'
          }
        ]
      : investmentsOpen
      ? [
          {
            id: 'bourse' as TabType,
            label: 'Investissements',
            icon: 'trending_up'
          }
        ]
      : [])
  ];

  return (
    <nav className="lg:hidden fixed bottom-0 left-0 w-full z-40 flex justify-around items-center px-4 pt-2 pb-safe-nav border-t border-[#E6DEC8] bg-white/95 backdrop-blur-xl shadow-lg">
      {tabs.map((tab) => {
        const isActive =
          currentTab === tab.id ||
          (tab.id === 'profil' && currentTab === 'bourse') ||
          (tab.id === 'boutiques' && (currentTab === 'boutiques' || currentTab.startsWith('boutique')));
        return (
          <button
            key={tab.id}
            onClick={() => {
              onChangeTab(tab.id);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`relative flex flex-col items-center justify-center transition-all duration-200 active:scale-95 py-1.5 px-2.5 rounded-xl min-w-[60px] cursor-pointer ${
              isActive
                ? 'text-[#9A6F07] font-bold bg-[#FFFDF7] border border-[#D4AF37] shadow-[0_2px_8px_rgba(212,175,55,0.18)]'
                : 'text-slate-500 hover:text-slate-900 border border-transparent'
            }`}
          >
            <span
              className={`material-symbols-outlined text-[22px] ${isActive ? 'font-bold text-[#9A6F07]' : ''}`}
            >
              {tab.icon}
            </span>
            <span className="text-[10px] tracking-tight mt-0.5 font-semibold">{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
