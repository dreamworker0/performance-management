/** 글 속의 http(s) 주소를 새 탭 링크로 바꿔 그린다. 알림 종과 공지 목록이 함께 쓴다. */
const URL_REGEX = /(https?:\/\/[^\s]+)/g;

export default function LinkedText({ text }: { text: string }) {
    if (!text) return null;
    return (
        <>
            {/* 묶음이 있는 정규식으로 나누면 홀수 번째가 주소다 */}
            {text.split(URL_REGEX).map((part, i) => (i % 2 === 1 ? (
                <a
                    key={i}
                    href={part}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary-500 hover:text-primary-600 dark:text-primary-400 dark:hover:text-primary-300 underline break-all"
                    onClick={(e) => e.stopPropagation()}
                >
                    {part}
                </a>
            ) : (
                <span key={i}>{part}</span>
            )))}
        </>
    );
}
