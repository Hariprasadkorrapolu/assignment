import { NextResponse } from 'next/server';
import { handleGraphQLQuery } from '@/lib/graphql';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { query, variables = {} } = body;

    // Authenticate user from headers (x-hasura-user-id or Authorization)
    const userId = req.headers.get('x-hasura-user-id') || req.headers.get('x-user-id') || 'user-orgA-owner';

    const result = await handleGraphQLQuery(query, variables, { userId });
    return NextResponse.json(result);
  } catch (error: any) {
    return NextResponse.json(
      {
        errors: [{ message: error.message || 'Internal Server Error' }],
      },
      { status: 400 }
    );
  }
}

export async function GET(req: Request) {
  return NextResponse.json({ status: 'Hasura GraphQL Endpoint Ready' });
}
