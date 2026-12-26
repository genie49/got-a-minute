/** 환경 변수를 읽어요. 빠졌으면 무엇을 채워야 하는지 알려 줘요. */
export function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`환경 변수 ${name}을 채워 주세요. .env.example에 설명이 있어요.`);
  return value;
}
