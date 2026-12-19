import {
    type LexType, TokenType, TokenText, TokenTextType, TokenTextCode, TokenTextInlineMath, TokenFootnoteList,
    type TokenUList, type TokenOList,
} from "./tokenTypes"



/**
 * Parses an array of LexType objects and returns an array of strings representing the parsed output.
 * @param input An array of LexType objects to be parsed.
 * @returns An array of strings representing the parsed output.
 */
export const parser = (input: LexType[]): string[] => {
    const output: string[] = []

    for (let i = 0; i < input.length; i++) {
        const token = input[i]

        switch (token.type) {
            case TokenType.Code: {
                const code = token.content || ""
                output.push(`\`\`\`${token.language ? token.language : ""}\n${code}${code.endsWith("\n") ? "" : "\n"
                    }\`\`\``)
                break
            }

            case TokenType.UList:

            case TokenType.Olist: {
                output.push(renderList(token))
                break
            }

            case TokenType.H2: {
                output.push(`## ${token.text || ""}`)
                break
            }

            case TokenType.H3: {
                output.push(`### ${token.text || ""}`)
                break
            }

            case TokenType.Blockquote: {
                output.push(renderRich(token.content, "> ").replace(/\n/g, '\n> \n')) // 修复部分引用不分段问题
                break
            }

            case TokenType.Text: {
                output.push(renderRich(token.content))
                break
            }

            case TokenType.HR: {
                output.push("\n---\n")
                break
            }

            case TokenType.Link: {
                output.push(`[${token.text || ""}](${token.href || ""})`)
                break
            }

            case TokenType.Figure:

            case TokenType.Gif: {
                // @ts-ignore
                window.no_save_img && !token.local ?
                    output.push(`[图片]`) :
                    output.push(`![](${token.local ? token.localSrc || token.src : token.src})`)
                break
            }

            case TokenType.Video: {
                // 创建一个虚拟的 DOM 节点
                const dom = document.createElement("video")
                dom.setAttribute("src", token.local ? token.localSrc || token.src : token.src)
                if (!token.local) dom.setAttribute("data-info", "文件还未下载，随时可能失效，请使用`下载全文为Zip`将视频一同下载下来")

                output.push(dom.outerHTML)
                break
            }

            case TokenType.Table: {
                //console.log(token)

                const rows = Array.isArray(token.content) ? token.content : []
                if (!rows.length) break

                const cols = rows.reduce((max, row) => Math.max(max, row.length), 0)
                if (!cols) break

                const widths = new Array(cols).fill(0)
                const res = []

                for (const row of rows) {
                    for (let j = 0; j < cols; j++) {
                        widths[j] = Math.max(widths[j], (row[j] || "").length)
                    }
                }

                const renderRow = (row: string[]): string => {
                    let res = ""
                    for (let i = 0; i < cols; i++) {
                        res += `| ${(row[i] || "").padEnd(widths[i])} `
                    }
                    res += "|"
                    return res
                }

                const renderSep = (): string => {
                    let res = ""
                    for (let i = 0; i < cols; i++) {
                        res += `| ${"-".repeat(widths[i])} `
                    }
                    res += "|"
                    return res
                }

                res.push(renderRow(rows[0]))
                res.push(renderSep())

                for (let i = 1; i < rows.length; i++) {
                    res.push(renderRow(rows[i]))
                }
                output.push(res.join("\n"))

                break
            }

            case TokenType.FootnoteList: {
                // 渲染脚注定义列表
                const footnotes = (token as TokenFootnoteList).items.map(item =>
                    `[^${item.id}]: ${item.tokens ? renderRich(item.tokens) : item.content || ""}`
                )
                output.push(footnotes.join("\n"))
                break
            }
        }
    }

    return output
}


/**
 * 渲染列表（支持二级及更深层的嵌套列表）。
 * 子列表相对父列表项缩进 4 个空格，兼容有序/无序列表的 Markdown 语法。
 */
const renderList = (token: TokenUList | TokenOList, indent: string = ""): string => {
    const ordered = token.type === TokenType.Olist
    return token.content.map((item, index) => {
        const marker = ordered ? `${index + 1}. ` : "- "
        let line = `${indent}${marker}${renderRich(item.content)}`
        if (item.children && item.children.length) {
            line += "\n" + item.children.map((child) => renderList(child, indent + "    ")).join("\n")
        }
        return line
    }).join("\n")
}


/**
 * Renders rich text based on an array of tokens.
 * @param input An array of TokenTextType objects representing the rich text to render.
 * @param joint An optional string to join the rendered text with.
 * @returns A string representing the rendered rich text.
 */
const renderRich = (input: TokenTextType[], joint: string = ""): string => {
    let res = ""

    for (let el of input) {
        switch (el.type) {
            case TokenType.Bold: {
                res += `**${renderRich(el.content)}** ` // 修复md阅读器识别带标点符号的加粗内容有误问题
                break
            }

            case TokenType.Italic: {
                res += `*${renderRich(el.content)}*`
                break
            }

            case TokenType.InlineLink: {
                res += `[${el.text}](${el.href})`
                break
            }

            case TokenType.PlainText: {
                res += el.text
                break
            }

            case TokenType.BR: {
                res += "\n" + joint
                break
            }

            case TokenType.InlineCode: {
                res += `\`${(el as TokenTextCode).content}\``
                break
            }

            case TokenType.Math: {
                const mathToken = el as TokenTextInlineMath;
                if (mathToken.display) {
                    res += `\n\n$$\n${mathToken.content}\n$$\n\n`
                } else {
                    res += `$${mathToken.content}$`
                }
                break
            }
        }
    }
    //console.log(joint +res)
    return joint + res
}
