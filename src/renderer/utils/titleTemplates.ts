import { TextStyle } from '../../shared/types/timeline';
import { TextAnimation } from '../../shared/types/textAnimation';

export interface TitleTemplate {
  id: string;
  name: string;
  category: 'tiktok' | 'youtube' | 'cinematic' | 'minimal' | 'retro' | 'luxury' | 'special';
  preview: string;      // short example text to show in preview
  style: Partial<TextStyle>;
  animation: TextAnimation;
  backgroundStyle?: {
    type: 'none' | 'solid' | 'gradient' | 'blur-box' | 'neon-glow' | 'outline-only';
    color?: string;
    gradient?: string;  // CSS gradient
    padding?: number;
    borderRadius?: number;
    opacity?: number;
  };
}

export const TITLE_TEMPLATES: TitleTemplate[] = [
  // TIKTOK CATEGORY
  {
    id: 'hormozi-bold',
    name: 'Hormozi Bold',
    category: 'tiktok',
    preview: 'HORMOZI BOLD',
    style: {
      fontFamily: 'Montserrat',
      fontSize: 72,
      color: '#FFFFFF',
      bold: true,
      fontWeight: 900,
      textTransform: 'uppercase',
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'solid',
      color: '#000000',
      opacity: 0.7,
      padding: 8,
      borderRadius: 4
    },
    animation: {
      preset: 'word-by-word',
      duration: 0.4,
      delay: 0,
      stagger: 0.05
    }
  },
  {
    id: 'tiktok-classic',
    name: 'TikTok Classic',
    category: 'tiktok',
    preview: 'TikTok Classic',
    style: {
      fontFamily: 'TikTok Sans',
      fontSize: 56,
      color: '#FFFFFF',
      bold: true,
      fontWeight: 700,
      textShadow: '2px 2px 4px rgba(0,0,0,0.8)',
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'slide-up',
      duration: 0.3,
      delay: 0,
      stagger: 0.05
    }
  },
  {
    id: 'neon-pop',
    name: 'Neon Pop',
    category: 'tiktok',
    preview: 'Neon Pop',
    style: {
      fontFamily: 'Orbitron',
      fontSize: 64,
      color: '#00FFE0',
      bold: true,
      fontWeight: 700,
      textShadow: '0 0 20px #00FFE0, 0 0 40px #00FFE0, 0 0 80px #00FFE0',
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'zoom-bounce',
      duration: 0.6,
      delay: 0,
      stagger: 0.05
    }
  },
  {
    id: 'fire-caption',
    name: 'Fire Caption',
    category: 'tiktok',
    preview: 'FIRE CAPTION',
    style: {
      fontFamily: 'Bebas Neue',
      fontSize: 80,
      color: '#FF4500',
      bold: false,
      fontWeight: 400,
      textTransform: 'uppercase',
      textShadow: '2px 2px 0px #FFD700',
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'elastic-pop',
      duration: 0.5,
      delay: 0,
      stagger: 0.05
    }
  },
  {
    id: 'soft-aesthetic',
    name: 'Soft Aesthetic',
    category: 'tiktok',
    preview: 'Soft Aesthetic',
    style: {
      fontFamily: 'Caveat',
      fontSize: 52,
      color: '#F8BBD0',
      bold: true,
      fontWeight: 700,
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'blur-box',
      color: 'rgba(255,255,255,0.1)',
      borderRadius: 12,
      padding: 8
    },
    animation: {
      preset: 'fade-in',
      duration: 0.6,
      delay: 0,
      stagger: 0.05,
      loopPreset: 'float'
    }
  },

  // YOUTUBE CATEGORY
  {
    id: 'youtube-bold',
    name: 'YouTube Bold',
    category: 'youtube',
    preview: 'YOUTUBE BOLD',
    style: {
      fontFamily: 'Anton',
      fontSize: 96,
      color: '#FFFFFF',
      bold: false,
      fontWeight: 400,
      textTransform: 'uppercase',
      strokeColor: '#000000',
      strokeWidth: 4,
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'zoom-in',
      duration: 0.2,
      delay: 0,
      stagger: 0.05
    }
  },
  {
    id: 'lower-third-pro',
    name: 'Lower Third Pro',
    category: 'youtube',
    preview: 'Lower Third Pro',
    style: {
      fontFamily: 'DM Sans',
      fontSize: 40,
      color: '#FFFFFF',
      bold: true,
      fontWeight: 600,
      alignment: 'left'
    },
    backgroundStyle: {
      type: 'solid',
      color: '#FF0000',
      padding: 10,
      borderRadius: 0,
      opacity: 1.0
    },
    animation: {
      preset: 'slide-right',
      duration: 0.4,
      delay: 0,
      stagger: 0.05
    }
  },
  {
    id: 'reaction-text',
    name: 'Reaction Text',
    category: 'youtube',
    preview: 'REACTION TEXT',
    style: {
      fontFamily: 'Impact',
      fontSize: 88,
      color: '#FFD700',
      bold: false,
      fontWeight: 400,
      textTransform: 'uppercase',
      textShadow: '3px 3px 0 #000',
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'shake',
      duration: 0.5,
      delay: 0,
      stagger: 0.05
    }
  },
  {
    id: 'clean-subtitle',
    name: 'Clean Subtitle',
    category: 'youtube',
    preview: 'Clean subtitle example',
    style: {
      fontFamily: 'Inter',
      fontSize: 36,
      color: '#FFFFFF',
      bold: false,
      fontWeight: 500,
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'solid',
      color: 'rgba(0,0,0,0.6)',
      borderRadius: 4,
      padding: 6,
      opacity: 0.6
    },
    animation: {
      preset: 'fade-in',
      duration: 0.2,
      delay: 0,
      stagger: 0.05
    }
  },

  // CINEMATIC CATEGORY
  {
    id: 'film-title',
    name: 'Film Title',
    category: 'cinematic',
    preview: 'FILM TITLE',
    style: {
      fontFamily: 'Cormorant Garamond',
      fontSize: 64,
      color: '#FFFFFF',
      bold: false,
      fontWeight: 300,
      letterSpacing: '8px',
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'letter-stagger',
      duration: 1.2,
      delay: 0,
      stagger: 0.08
    }
  },
  {
    id: 'epic-reveal',
    name: 'Epic Reveal',
    category: 'cinematic',
    preview: 'EPIC REVEAL',
    style: {
      fontFamily: 'Cinzel',
      fontSize: 72,
      color: '#FFFFFF',
      bold: false,
      fontWeight: 400,
      textShadow: '0 0 30px rgba(255,255,255,0.5)',
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'blur-in',
      duration: 1.5,
      delay: 0,
      stagger: 0.05
    }
  },
  {
    id: 'thriller',
    name: 'Thriller',
    category: 'cinematic',
    preview: 'THRILLER',
    style: {
      fontFamily: 'Bebas Neue',
      fontSize: 88,
      color: '#CC0000',
      bold: false,
      fontWeight: 400,
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'glitch',
      duration: 0.8,
      delay: 0,
      stagger: 0.05
    }
  },

  // MINIMAL CATEGORY
  {
    id: 'clean-modern',
    name: 'Clean Modern',
    category: 'minimal',
    preview: 'Clean Modern',
    style: {
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 44,
      color: '#FFFFFF',
      bold: false,
      fontWeight: 300,
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'fade-in',
      duration: 0.5,
      delay: 0,
      stagger: 0.05
    }
  },
  {
    id: 'luxury',
    name: 'Luxury',
    category: 'luxury',
    preview: 'LUXURY',
    style: {
      fontFamily: 'Playfair Display',
      fontSize: 56,
      color: '#C9A84C',
      bold: true,
      fontWeight: 700,
      letterSpacing: '4px',
      textTransform: 'uppercase',
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'fade-in',
      duration: 0.8,
      delay: 0,
      stagger: 0.05
    }
  },
  {
    id: 'minimalist-line',
    name: 'Minimalist Line',
    category: 'minimal',
    preview: 'Minimalist Line',
    style: {
      fontFamily: 'Josefin Sans',
      fontSize: 48,
      color: '#FFFFFF',
      bold: false,
      fontWeight: 100,
      borderBottom: '1px solid white',
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'slide-left',
      duration: 0.6,
      delay: 0,
      stagger: 0.05
    }
  },

  // RETRO CATEGORY
  {
    id: 'retro-80s',
    name: '80s Retro',
    category: 'retro',
    preview: '80s Retro',
    style: {
      fontFamily: 'Orbitron',
      fontSize: 64,
      color: '#FF00FF',
      bold: true,
      fontWeight: 900,
      textShadow: '3px 3px 0 #00FFFF, 6px 6px 0 #FF00FF',
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'typewriter',
      duration: 1.0,
      delay: 0,
      stagger: 0.05
    }
  },
  {
    id: 'vintage',
    name: 'Vintage',
    category: 'retro',
    preview: 'Vintage',
    style: {
      fontFamily: 'Lobster',
      fontSize: 72,
      color: '#F4E4C1',
      bold: false,
      fontWeight: 400,
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'solid',
      color: 'rgba(139,69,19,0.4)',
      borderRadius: 8,
      padding: 8,
      opacity: 0.4
    },
    animation: {
      preset: 'zoom-in',
      duration: 0.4,
      delay: 0,
      stagger: 0.05
    }
  },

  // SPECIAL CATEGORY
  {
    id: 'karaoke-word',
    name: 'Karaoke Word',
    category: 'special',
    preview: 'Karaoke',
    style: {
      fontFamily: 'Montserrat',
      fontSize: 52,
      color: '#FFD700',
      bold: true,
      fontWeight: 800,
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'solid',
      color: 'rgba(0,0,0,0.5)',
      padding: 8,
      borderRadius: 6,
      opacity: 0.5
    },
    animation: {
      preset: 'word-by-word',
      duration: 0.1,
      delay: 0,
      stagger: 0.1
    }
  },
  {
    id: 'scramble-reveal',
    name: 'Scramble Reveal',
    category: 'special',
    preview: 'Scramble Reveal',
    style: {
      fontFamily: 'Space Grotesk',
      fontSize: 60,
      color: '#00FF88',
      bold: true,
      fontWeight: 700,
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'scramble',
      duration: 1.2,
      delay: 0,
      stagger: 0.05
    }
  },
  {
    id: 'bounce-pop',
    name: 'Bounce Pop',
    category: 'special',
    preview: 'Bounce Pop!',
    style: {
      fontFamily: 'Fredoka One',
      fontSize: 68,
      color: '#FF6B6B',
      bold: false,
      fontWeight: 400,
      colorCycle: ['#FF6B6B', '#FFA86B', '#FFD06B', '#6BFF8B', '#6B8BFF', '#D06BFF'],
      alignment: 'center'
    },
    backgroundStyle: {
      type: 'none'
    },
    animation: {
      preset: 'zoom-bounce',
      duration: 0.6,
      delay: 0,
      stagger: 0.05,
      loopPreset: 'float'
    }
  }
];
