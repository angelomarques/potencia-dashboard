import "server-only";
import { d1Batch } from "@/lib/db/d1-http";
import { defaultColumnsForBoard } from "@/lib/kanban/load-board-data";

export const FASHION_KINGDOM_PROJECT_SLUG = "fashion-kingdom";
export const FASHION_KINGDOM_PROJECT_NAME = "Fashion Kingdom";
export const FASHION_KINGDOM_APP_ID = "app_fashion-kingdom";
export const FASHION_KINGDOM_BOARD_ID = "board_fashion-kingdom";

export type FashionKingdomPieceSeed = {
  slug: string;
  name: string;
  photoUrl: string;
  affiliateUrl: string;
};

export type FashionKingdomLookSeed = {
  slug: string;
  lookNumber: number;
  character: string;
  pieces: FashionKingdomPieceSeed[];
};

export const FASHION_KINGDOM_LOOKS: FashionKingdomLookSeed[] = [
  {
    slug: "hermione",
    lookNumber: 1,
    character: "Hermione",
    pieces: [
      {
        slug: "cardigan",
        name: "Cardigan",
        photoUrl:
          "https://img.ltwebstatic.com/v4/j/dps/PS202611041600/01bb2e3b1d5ece17c4cbf68c6360baa13fc894548bd038e8b5258f86ad3b9e5a_thumbnail_405x552.jpg",
        affiliateUrl:
          "https://onelink.shein.com/64/6bpaj841xsmv?ismg_ol=DCdJC4GX8hm_01_KOC-C",
      },
      {
        slug: "skirt",
        name: "Skirt",
        photoUrl:
          "https://img.ltwebstatic.com/images3_pi/2024/04/03/5c/1712112284ba21e9d2a7db8f4b6217e935da459ff1_thumbnail_405x552.jpg",
        affiliateUrl:
          "https://onelink.shein.com/64/6bpaje15antf?ismg_ol=1JlIsWH3WH8_01_KOC-C",
      },
      {
        slug: "tote-bag",
        name: "Tote bag",
        photoUrl:
          "https://img.ltwebstatic.com/v4/j/spmp/2026/01/14/66/1768371337f0df6f4f03ddedae35e39df20e54b93d_thumbnail_405x552.jpg",
        affiliateUrl:
          "https://onelink.shein.com/64/6bpajhz7i2j6?ismg_ol=Gn8tfyoeNlk_01_KOC-C",
      },
    ],
  },
  {
    slug: "luna",
    lookNumber: 2,
    character: "Luna",
    pieces: [
      {
        slug: "top",
        name: "Top",
        photoUrl:
          "https://img.ltwebstatic.com/v4/j/pi/2026/03/31/63/1774918639db7a33d94cd95a62b31b24ffa4658ac3_thumbnail_405x552.jpg",
        affiliateUrl:
          "https://onelink.shein.com/64/6bpajnwauxpv?ismg_ol=AcL55qldmM1_01_KOC-C",
      },
      {
        slug: "skirt",
        name: "Skirt",
        photoUrl:
          "https://img.ltwebstatic.com/images3_pi/2025/02/25/70/17404507126ac4368144cb60dc5843737361d73e59_thumbnail_405x552.jpg",
        affiliateUrl:
          "https://onelink.shein.com/64/6bpajrud31pu?ismg_ol=4FBRMzhfAPr_01_KOC-C",
      },
      {
        slug: "necklace",
        name: "Necklace",
        photoUrl:
          "https://img.ltwebstatic.com/images3_spmp/2023/05/09/168360284169f106f7497827b4cfbb2f30ca5be8b4_thumbnail_405x552.jpg",
        affiliateUrl:
          "https://onelink.shein.com/64/6bpajxrgfwv3?ismg_ol=C1CzB7xA5BU_01_KOC-C",
      },
    ],
  },
  {
    slug: "draco",
    lookNumber: 3,
    character: "Draco",
    pieces: [
      {
        slug: "turtleneck",
        name: "Turtleneck",
        photoUrl:
          "https://img.ltwebstatic.com/v4/j/dps/PS202608301018/2ae376bdadb398a63427b43aa053c62d7debbd077e40b23de5a9b4cd0958b3ac_thumbnail_405x552.jpg",
        affiliateUrl:
          "https://onelink.shein.com/64/6bpak1pio0vp?ismg_ol=HuwekHTot5o_01_KOC-C",
      },
      {
        slug: "coat",
        name: "Coat",
        photoUrl:
          "https://img.ltwebstatic.com/v4/j/spmp/2026/11/07/44/17940365766a733293fd839b345f7d0e58a1454874_thumbnail_405x552.jpg",
        affiliateUrl:
          "https://onelink.shein.com/64/6bpak7mm06qx?ismg_ol=GRJDmK8YpXy_01_KOC-C",
      },
      {
        slug: "chain",
        name: "Chain",
        photoUrl:
          "https://img.ltwebstatic.com/v4/j/spmp/2026/01/22/2a/1769046890cffc87056e750104d23dfa72bc9ad30f_thumbnail_405x552.jpg",
        affiliateUrl:
          "https://onelink.shein.com/64/6bpakbko66vn?ismg_ol=JY7qDQNjZVY_01_KOC-C",
      },
    ],
  },
  {
    slug: "harry",
    lookNumber: 4,
    character: "Harry",
    pieces: [
      {
        slug: "varsity-jacket",
        name: "Varsity jacket",
        photoUrl:
          "https://img.ltwebstatic.com/images3_pi/2024/10/17/37/1729094455eec0b0f482098e2206e68991482c965e_thumbnail_405x552.jpg",
        affiliateUrl:
          "https://onelink.shein.com/64/6bpakhhrj226?ismg_ol=KvWijiNfHAG_01_KOC-C",
      },
      {
        slug: "jeans",
        name: "Jeans",
        photoUrl:
          "https://img.ltwebstatic.com/images3_pi/2024/12/24/3e/17350399827443ab9188a48ccdba0d8ff1eac19d6d_thumbnail_405x552.jpg",
        affiliateUrl:
          "https://onelink.shein.com/64/6bpaklftsklw?ismg_ol=0gYMAqthq83_01_KOC-C",
      },
      {
        slug: "glasses",
        name: "Glasses",
        photoUrl:
          "https://img.ltwebstatic.com/images3_pi/2022/04/02/1648878674b795cb35d0fb4b3ae946f22ced82b1df_thumbnail_405x552.jpg",
        affiliateUrl:
          "https://onelink.shein.com/64/6bpakrcx2mn6?ismg_ol=9jq3lYB3tyJ_01_KOC-C",
      },
    ],
  },
];

export function fashionKingdomLookId(slug: string): string {
  return `look_fk_${slug}`;
}

export function fashionKingdomPieceId(
  lookSlug: string,
  pieceSlug: string,
): string {
  return `lookpiece_fk_${lookSlug}_${pieceSlug}`;
}

export async function seedFashionKingdomLooks(): Promise<void> {
  const now = Date.now();
  const columns = defaultColumnsForBoard(FASHION_KINGDOM_BOARD_ID);

  const statements: { sql: string; params: unknown[] }[] = [
    {
      sql: `INSERT OR IGNORE INTO apps (id, slug, name, description, created_at)
            VALUES (?, ?, ?, ?, ?)`,
      params: [
        FASHION_KINGDOM_APP_ID,
        FASHION_KINGDOM_PROJECT_SLUG,
        FASHION_KINGDOM_PROJECT_NAME,
        null,
        now,
      ],
    },
    {
      sql: `INSERT OR IGNORE INTO boards (id, app_id, name, description, created_by, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params: [
        FASHION_KINGDOM_BOARD_ID,
        FASHION_KINGDOM_APP_ID,
        `${FASHION_KINGDOM_PROJECT_NAME} Board`,
        `${FASHION_KINGDOM_PROJECT_NAME} kanban board`,
        null,
        now,
        now,
      ],
    },
    ...columns.map((col) => ({
      sql: `INSERT OR IGNORE INTO columns (id, board_id, name, position, color, created_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      params: [col.id, col.board_id, col.name, col.position, col.color, now],
    })),
  ];

  for (const look of FASHION_KINGDOM_LOOKS) {
    const lookId = fashionKingdomLookId(look.slug);
    const coverImageUrl = look.pieces[0]?.photoUrl ?? null;
    statements.push({
      sql: `INSERT OR IGNORE INTO cms_looks (
              id, project_slug, slug, look_number, character, title, status,
              locale, cover_image_url, scheduled_for, published_at, created_by,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        lookId,
        FASHION_KINGDOM_PROJECT_SLUG,
        look.slug,
        look.lookNumber,
        look.character,
        look.character,
        "published",
        "en-US",
        coverImageUrl,
        null,
        now,
        null,
        now,
        now,
      ],
    });

    look.pieces.forEach((piece, index) => {
      statements.push({
        sql: `INSERT OR IGNORE INTO cms_look_pieces (
                id, look_id, slug, name, photo_url, affiliate_url, sort_order,
                created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          fashionKingdomPieceId(look.slug, piece.slug),
          lookId,
          piece.slug,
          piece.name,
          piece.photoUrl,
          piece.affiliateUrl,
          index,
          now,
          now,
        ],
      });
    });
  }

  await d1Batch(statements);
}
