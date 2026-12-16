export type LegalImageKey =
  | 'courthouseColumns'
  | 'lawLibrary'
  | 'contractSigning'
  | 'legalChambers'
  | 'courthouseStone'
  | 'justiceScales'

export interface LegalImageAsset {
  src: string
  alt: string
}

export const LEGAL_IMAGES: Record<LegalImageKey, LegalImageAsset> = {
  courthouseColumns: {
    src: 'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?auto=format&fit=crop&w=1600&q=80',
    alt: 'Judge gavel, brass scales of justice, and bound legal volumes on a desk',
  },
  lawLibrary: {
    src: 'https://images.unsplash.com/photo-1505664194779-8beaceb93744?auto=format&fit=crop&w=1600&q=80',
    alt: 'Rows of leather-bound law books in a classic legal library',
  },
  contractSigning: {
    src: 'https://images.unsplash.com/photo-1450101499163-c8848c66ca85?auto=format&fit=crop&w=1600&q=80',
    alt: 'Reviewing and signing a formal legal contract on a desk',
  },
  legalChambers: {
    src: 'https://images.unsplash.com/photo-1589391886645-d51941baf7fb?auto=format&fit=crop&w=1600&q=80',
    alt: 'Legal chambers desk with gavel and reference law books',
  },
  courthouseStone: {
    src: 'https://images.unsplash.com/photo-1479142506502-19b3a3b7ff33?auto=format&fit=crop&w=1600&q=80',
    alt: 'Classical courthouse stone architecture and columns',
  },
  justiceScales: {
    src: 'https://images.unsplash.com/photo-1593115057322-e94b77572f20?auto=format&fit=crop&w=1600&q=80',
    alt: 'Brass scales of justice beside legal reference volumes',
  },
}
