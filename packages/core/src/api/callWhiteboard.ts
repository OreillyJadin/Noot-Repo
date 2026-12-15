import { getSupabase } from '../supabase';

export const WHITEBOARD_COLORS = ['ink', 'blue', 'red'] as const;
export type WhiteboardColor = typeof WHITEBOARD_COLORS[number];
export type WhiteboardDrawing = { color: WhiteboardColor; points: number[] };
export type WhiteboardStroke = WhiteboardDrawing & { id: number };

let subscriptionId = 0;

function mapStroke(row: Record<string, unknown>): WhiteboardStroke {
  return { id: Number(row.id), color: row.color as WhiteboardColor, points: row.points as number[] };
}

export const callWhiteboard = {
  async list(bookingId: string): Promise<WhiteboardStroke[]> {
    const strokes: WhiteboardStroke[] = [];
    const pageSize = 500;
    for (;;) {
      const { data, error } = await getSupabase()
        .from('call_whiteboard_strokes')
        .select('id,color,points')
        .eq('booking_id', bookingId)
        .gt('id', strokes.at(-1)?.id ?? 0)
        .order('id')
        .limit(pageSize);
      if (error) throw error;
      strokes.push(...data.map(mapStroke));
      if (data.length < pageSize) return strokes;
    }
  },

  async draw(bookingId: string, drawing: WhiteboardDrawing): Promise<WhiteboardStroke> {
    const { data, error } = await getSupabase()
      .from('call_whiteboard_strokes')
      .insert({ booking_id: bookingId, color: drawing.color, points: drawing.points })
      .select('id,color,points')
      .single();
    if (error) throw error;
    return mapStroke(data);
  },

  subscribe(bookingId: string, onStroke: (stroke: WhiteboardStroke) => void, onStatus: (connected: boolean) => void): () => void {
    const client = getSupabase();
    const channel = client.channel(`call-whiteboard:${bookingId}:${++subscriptionId}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'call_whiteboard_strokes', filter: `booking_id=eq.${bookingId}`,
      }, ({ new: stroke }) => onStroke(mapStroke(stroke)))
      .subscribe((status) => onStatus(status === 'SUBSCRIBED'));
    return () => { void client.removeChannel(channel); };
  },
};
