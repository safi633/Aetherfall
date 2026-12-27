export default async ({ page }) => {
  const fs = await import("fs");
  // drive the real menu frame at four points of the cinematic
  for (const [i, t] of (process.env.S || "2,27").split(";").map((s) => s.split(",").map(Number))) {
    const u = await page.evaluate((t) => window.__game.debug.menuShot(t), t);
    fs.writeFileSync(`shots/menu${i}.jpg`, Buffer.from(u.split(",")[1], "base64"));
    console.log("menu shot", i);
  }
};
