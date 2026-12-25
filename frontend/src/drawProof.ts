export type Receipt = {
  receipt_id: string;
  client_id: string;
  team_name: string;
  received_at: number;
};

export type DrawReveal = {
  round_id: string;
  seed: string;
  receipts: Receipt[];
  selected_receipt_id: string | null;
  audit_hash: string;
};

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  return toHex(await crypto.subtle.digest("SHA-256", bytes));
}

export async function verifyDraw(
  roomId: string,
  commitment: string,
  reveal: DrawReveal,
): Promise<boolean> {
  const receipts = [...reveal.receipts].sort((a, b) =>
    a.receipt_id.localeCompare(b.receipt_id),
  );
  const receiptIds = receipts.map((receipt) => receipt.receipt_id);
  const commitmentHash = await sha256(
    "buzzer-draw-v1:" + roomId + ":" + reveal.round_id + ":" + reveal.seed,
  );
  let pickedIndex = -1;
  if (receiptIds.length) {
    const count = BigInt(receiptIds.length);
    const range = 1n << 256n;
    const acceptanceLimit = range - (range % count);
    for (let counter = 0; ; counter += 1) {
      const pickHash = await sha256(
        "buzzer-pick-v1:" +
          reveal.seed +
          ":" +
          reveal.round_id +
          ":" +
          receiptIds.join(",") +
          ":" +
          counter,
      );
      const value = BigInt("0x" + pickHash);
      if (value < acceptanceLimit) {
        pickedIndex = Number(value % count);
        break;
      }
    }
  }
  const pickedReceipt = receiptIds[pickedIndex] ?? null;
  const canonical = JSON.stringify({
    round_id: reveal.round_id,
    seed: reveal.seed,
    receipts,
    selected_receipt_id: reveal.selected_receipt_id,
  });
  const auditHash = await sha256(canonical);

  return (
    commitmentHash === commitment.toLowerCase() &&
    pickedReceipt === reveal.selected_receipt_id &&
    auditHash === reveal.audit_hash.toLowerCase()
  );
}

export function downloadProof(
  roomId: string,
  commitment: string,
  reveal: DrawReveal,
): void {
  const file = new Blob(
    [
      JSON.stringify(
        {
          algorithm: "buzzer-draw-v1",
          room_id: roomId,
          draw_commitment: commitment,
          draw_reveal: reveal,
        },
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = "signal-draw-" + reveal.round_id + ".json";
  link.click();
  URL.revokeObjectURL(url);
}
