import { render } from "@cf-wasm/og/workerd";

export interface OgCardData {
  title: string;
  moduleKind: string;
  palette: string[];
  stillDataUrl?: string;
}

function sanitizeText(text: string, maxLen: number): string {
  return (
    text
      .replace(/[\r\n\t<>]/g, " ")
      .trim()
      .slice(0, maxLen) || "Emberloom Creation"
  );
}

function sanitizeHex(hex: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#f6c453";
}

/**
 * Renders a 1200x630 PNG Open Graph card inside Cloudflare Workers using static WASM
 * (@cf-wasm/satori + @cf-wasm/resvg + bundled Noto Sans font — zero remote requests).
 */
export async function renderOgPng(data: OgCardData): Promise<Uint8Array> {
  const title = sanitizeText(data.title, 60);
  const badge = sanitizeText(data.moduleKind.toUpperCase(), 18);
  const colors = (
    data.palette.length > 0 ? data.palette : ["#120d1d", "#35214d", "#d95b7a", "#f07b42", "#f6c453"]
  )
    .slice(0, 6)
    .map(sanitizeHex);

  // Only allow safe local PNG data URLs; never fetch remote images from OG renderer
  const safeStill =
    data.stillDataUrl &&
    /^data:image\/png;base64,[A-Za-z0-9+/=]{16,120000}$/.test(data.stillDataUrl)
      ? data.stillDataUrl
      : null;

  const element = {
    type: "div",
    props: {
      style: {
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "56px 64px",
        background: "linear-gradient(135deg, #120d1d 0%, #271d3d 58%, #35214d 100%)",
        color: "#f6f0fa",
        fontFamily: "Noto Sans"
      },
      children: [
        {
          type: "div",
          props: {
            style: {
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              width: "700px",
              height: "518px"
            },
            children: [
              {
                type: "div",
                props: {
                  style: {
                    display: "flex",
                    alignItems: "center",
                    gap: "14px"
                  },
                  children: [
                    {
                      type: "div",
                      props: {
                        style: {
                          padding: "8px 18px",
                          borderRadius: "999px",
                          background: "#35214d",
                          border: "2px solid #f6c453",
                          color: "#f6c453",
                          fontSize: "20px",
                          fontWeight: 700
                        },
                        children: badge
                      }
                    },
                    {
                      type: "div",
                      props: {
                        style: { color: "#cbbde3", fontSize: "20px" },
                        children: "DUSKLOOM SPEC 0.1.1"
                      }
                    }
                  ]
                }
              },
              {
                type: "div",
                props: {
                  style: {
                    display: "flex",
                    flexDirection: "column",
                    gap: "18px"
                  },
                  children: [
                    {
                      type: "div",
                      props: {
                        style: {
                          fontSize: "62px",
                          fontWeight: 700,
                          lineHeight: 1.1,
                          color: "#f6f0fa"
                        },
                        children: title
                      }
                    },
                    {
                      type: "div",
                      props: {
                        style: {
                          fontSize: "26px",
                          color: "#cbbde3"
                        },
                        children: "Made with Emberloom — draw, rig, score and swing at dusk."
                      }
                    }
                  ]
                }
              },
              {
                type: "div",
                props: {
                  style: {
                    display: "flex",
                    flexDirection: "column",
                    gap: "18px"
                  },
                  children: [
                    {
                      type: "div",
                      props: {
                        style: { display: "flex", gap: "12px" },
                        children: colors.map((hex) => ({
                          type: "div",
                          props: {
                            style: {
                              width: "68px",
                              height: "28px",
                              borderRadius: "8px",
                              background: hex,
                              border: "2px solid rgba(255,255,255,0.22)"
                            }
                          }
                        }))
                      }
                    },
                    {
                      type: "div",
                      props: {
                        style: {
                          display: "flex",
                          alignItems: "center",
                          gap: "14px",
                          fontSize: "28px",
                          fontWeight: 700,
                          color: "#f6c453",
                          letterSpacing: "4px"
                        },
                        children: "EMBERLOOM"
                      }
                    }
                  ]
                }
              }
            ]
          }
        },
        {
          type: "div",
          props: {
            style: {
              width: "340px",
              height: "340px",
              borderRadius: "28px",
              background: "#1c152c",
              border: "3px solid #f07b42",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden"
            },
            children: safeStill
              ? {
                  type: "img",
                  props: {
                    src: safeStill,
                    width: 280,
                    height: 280,
                    style: { objectFit: "contain" }
                  }
                }
              : {
                  type: "div",
                  props: {
                    style: {
                      width: "160px",
                      height: "160px",
                      borderRadius: "999px",
                      background: "linear-gradient(180deg, #f6c453 0%, #f07b42 65%, #d95b7a 100%)"
                    }
                  }
                }
          }
        }
      ]
    }
  };

  const rendered = await render(element as never, {
    width: 1200,
    height: 630
  }).asPng();

  return rendered.image;
}
