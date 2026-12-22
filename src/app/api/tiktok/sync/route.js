import { GET as handle } from '../../../tiktok/route'
export const dynamic = 'force-dynamic'
export function GET(request) { return handle(request) }
