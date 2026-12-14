import * as JSZip from "jszip"
import { lexer } from "./core/lexer"
import { TokenType, TokenFigure } from "./core/tokenTypes"
import { parser } from "./core/parser"
import { getAuthor, getTitle, getURL, getTime, getUpvote, getCommentNum, getRemark, getCommentSwitch, getLocation, sanitizeFilename } from "./core/utils"
import savelex from "./core/savelex"
import { renderAllComments } from "./core/renderComments"
import { showToast } from "./core/toast"
import { hideObsidianModal } from "./core/obsidianSaver"

interface DealItemResult {
    zip?: JSZip;
    textString?: string;
    title?: string;
    authorId?: string;
}

function detectScene(): string | null {
    const pathname = location.pathname
    let scene: string | null = null
    if (pathname == "/follow") scene = "follow"
    else if (pathname.includes("/people") || pathname.includes("/org")) scene = "people"
    else if (pathname.includes("/question") && !pathname.includes('answer')) scene = "question"
    else if (pathname.includes("/question") && pathname.includes('answer')) scene = "answer"
    else if (pathname.includes("/pin")) scene = "pin"
    else if (location.hostname == "zhuanlan.zhihu.com") scene = "article"
    else if (pathname.includes("/collection")) scene = "collection"
    else if (pathname.includes("/search")) scene = "collection"
    else if (location.href == "https://www.zhihu.com/") scene = "collection"//搜索、推荐、收藏夹似乎一样
    else console.log("未知场景")
    //https://www.zhihu.com/question/2377606804/answers/updated 按时间排序的问题
    if (pathname.slice(0, 9) == "/question" && !pathname.includes('updated')) scene = "question"
    return scene
}

function detectType(dom: HTMLElement, bt?: string, ev?: Event): string | null {
    //ContentItem
    let type
    if (dom.closest('.AnswerItem')) type = "answer"
    else if (dom.closest('.ArticleItem')) type = "article"
    else if (dom.closest('.Post-content')) type = "article"
    else if (dom.closest('.PinItem')) type = "pin"
    else {
        console.log("未知内容")

        if (!ev) {
            alert('请勿收起又展开内容，否则会保存失败。请手动重新保存。')
        }
        else {
            const target = ev.target instanceof Element ? ev.target : null
            const zhw = target?.closest('.zhihubackup-wrap')
            const textarea = zhw?.querySelector('textarea') as HTMLTextAreaElement | null
            const fa = zhw?.closest('.ContentItem') || zhw?.closest('.Post-content') || zhw?.closest('.HotLanding-contentItem')
            if (!fa || !textarea || !bt) {
                alert('请勿收起又展开内容，否则会保存失败。请重新保存。')
            } else {
                const backup = textarea.value
                setTimeout(() => {
                    const currentTextarea = fa.querySelector('textarea') as HTMLTextAreaElement | null
                    if (currentTextarea) currentTextarea.value = backup
                }, 200)
                setTimeout(() => {
                    const button = fa.querySelector(`.to-${bt}`) as HTMLElement | null
                    button?.click()
                }, 250)
            }
        }
        document.querySelectorAll('.zhihubackup-wrap').forEach((w) => w.remove())
        // @ts-ignore
        if (typeof window.zhbf === "function") setTimeout(window.zhbf, 100)
        return;
    }
    return type
}

export default async (dom: HTMLElement, button?: string, event?: Event): Promise<DealItemResult> => {
    //console.log(dom)
    //确认场景
    let scene = detectScene()
    let type = detectType(dom, button, event)
    if (!type) {
        return
    }
    //console.log(scene + type)

    if (!scene || !type) return;
    /*     try {
            // @ts-ignore 仅供调试
            var gminfo = GM_info
            console.log(gminfo)
            script.name
        } catch (e) {
        } */

    showToast('✅ 开始保存');
    const title = getTitle(dom, scene, type),
        author = getAuthor(dom, scene, type),
        time = await getTime(dom, scene),//?????????
        url = getURL(dom, scene, type),
        upvote_num = getUpvote(dom, scene, type),
        comment_num = getCommentNum(dom, scene, type),
        Location = getLocation(dom, scene, type)
    let remark = getRemark(dom)

    if (remark === "非法备注") {
        alert(decodeURIComponent("备注不可包含%20%20%2F%20%3A%20*%20%3F%20%22%20%3C%20%3E%20%7C"))
        return;
    }
    remark ? remark = "_" + remark : 0

    if (button == 'png') {
        const imgs = dom.querySelectorAll('figure img')
        let noload
        imgs.forEach((i: HTMLImageElement) => {
            if (i.src.match(/data\:image\/svg\+xml;.*><\/svg>/)) noload = 1
        })
        if (noload) {
            alert('内容中还有未加载的图片，请滚动到底，使图都加载后再保存\n若效果不好，可使用其他软件保存')
            return;
        }
        return {
            title: getFilename()
        }
    }

    // 复制与下载纯文本时不保存图片，影响所有parser()，还有评论的图片，暂存到window
    var no_save_img = false,
        skip_empty_p = false
    try {
        // @ts-ignore
        no_save_img = GM_getValue("no_save_img")
        // @ts-ignore
        window.no_save_img = no_save_img
        // @ts-ignore
        skip_empty_p = GM_getValue("skip_empty_p")
        // @ts-ignore
        window.skip_empty_p = skip_empty_p

    } catch (e) {
        console.warn(e)
    }

    /**
     * 生成frontmatter
     * 标题，链接，作者名，赞数，评论数，创建时间，修改时间
     * (author.badge ? ('\nauthor_badge: ' + author.badge) : '')
     */
    const yamlScalar = (value: unknown): string => JSON.stringify(String(value ?? ""))
    const yamlNumber = (value: unknown): string => {
        const number = typeof value === "number" ? value : Number(value)
        return Number.isFinite(number) ? String(number) : "0"
    }
    const getFrontmatter = (): string => [
        '---',
        `title: ${yamlScalar(title)}`,
        `url: ${yamlScalar(url)}`,
        `author: ${yamlScalar(author.name)}`,
        `author_id: ${yamlScalar(author.id)}`,
        `author_badge: ${yamlScalar(author.badge || "")}`,
        ...(Location ? [`location: ${yamlScalar(Location)}`] : []),
        `created: ${yamlScalar(time.created)}`,
        `modified: ${yamlScalar(time.modified)}`,
        `upvote_num: ${yamlNumber(upvote_num)}`,
        `comment_num: ${yamlNumber(comment_num)}`,
        '---',
        ''
    ].join('\n')

    /**
     * 生成文件名
     */
    function getFilename(): string {
        let fm = title + "_" + author.name + "_" + (time.modified || "").slice(0, 10) + remark
        try {
            // @ts-ignore
            var efm = GM_getValue("edit_Filename")
            if (efm) {
                const evaluated = eval(efm)
                if (typeof evaluated === "string" && evaluated.trim()) fm = evaluated
            }
        } catch (e) {
            console.warn(e)
        }
        return sanitizeFilename(fm)
    }

    /**
     * 生成目录
     */
    const TOC = ((): string[] | null => {
        const tocParent = dom.closest('.ContentItem') || dom.closest('.Post-content')
        const toc = tocParent?.querySelector(".Catalog-content")
        let items: string[] = []
        if (toc) {
            let i = 1, j = 1
            toc.childNodes.forEach((e) => {
                if (e instanceof Element && e.classList.contains('Catalog-FirstLevelTitle')) {
                    items.push(i++ + '. ' + (e.textContent || ""))
                    j = 1
                }
                else if (e instanceof Element && e.textContent) {
                    items.push('    ' + j++ + '. ' + e.textContent)
                }
            })
            return ['## 目录', items.join('\n')]
        }
        else return null
    })()

    const lex = lexer(dom.childNodes as NodeListOf<Element>, type)
    var md: string[] = [], originPinMD: string[] = []

    //console.log("lex", lex)
    //保存文章头图
    let headImg = document.querySelector('span>picture>img')
    if (scene == 'article' && headImg) {
        const src = headImg.getAttribute("src")
        if (src) lex.unshift({
            type: TokenType.Figure,
            src,
            local: false,
            dom: headImg
        } as TokenFigure)
    }

    //是转发的想法，对源想法解析，并准备附加到新想法下面
    const pinItem = dom.closest('.PinItem')
    const originPin = pinItem?.querySelector(".PinItem-content-originpin")
    if (type == "pin" && originPin) {
        const dom2 = originPin.querySelector(".RichText")
        if (dom2) {
            const lex2 = lexer(dom2.childNodes as NodeListOf<Element>, type)
            //markdown = markdown.concat(parser(lex2).map((l) => "> " + l))
            originPinMD.push('\n\n' + parser(lex2).map((l) => "> " + l).join("\n> \n"))
        }
    }

    // 获取想法图片/标题
    if (type == "pin") {
        const pinTitle = pinItem?.querySelector(".ContentItem-title")
        if (pinTitle)
            lex.unshift({
                type: TokenType.Text,
                content: [{
                    type: TokenType.PlainText,
                    text: '**' + (pinTitle.textContent || "") + '**'
                }]
            })
        if (pinItem?.querySelector(".PinItem-remainContentRichText")) {
            const imgs = pinItem.querySelectorAll(".PinItem-remainContentRichText img")
            imgs.forEach((img) => {
                const src = img.getAttribute("data-original") || img.getAttribute("data-actualsrc")
                if (!src) return
                lex.push({
                    type: TokenType.Figure,
                    src,
                    local: false,
                } as TokenFigure)
            })
        }
    }


    //解析评论
    let commentText = ''
    let commentsImgs: Array<{ url: string, fileName: string }> = []
    const dealComments = async () => {
        try {
            if (getCommentSwitch(dom)) {
                const p = dom.closest('.ContentItem') || dom.closest('.Post-content')
                const openComment = p?.querySelector(".Comments-container")
                const itemId = `${type}${url.split('/').filter(Boolean).pop() || ""}`
                if (!p || !itemId) return
                let tip = ''

                const closedMessage = openComment?.querySelector('.css-189h5o3')
                if (closedMessage) {
                    let t = '**' + (closedMessage.textContent || "") + '**' //评论区已关闭|暂无评论
                    if (button == 'text' || button == 'copy') commentText = t
                    else if (button == 'zip') zip?.file("comments.md", t)
                }
                else {
                    if (openComment && openComment.querySelector('.css-1tdhe7b')) tip = '**评论内容由作者筛选后展示**\n\n'

                    // @ts-ignore 
                    const commentsData = window.ArticleComments?.[itemId]?.comments as Map<string, any> | undefined
                    if (!(commentsData instanceof Map)) {
                        if (!openComment) return;//既没评论数据也没展开评论区
                        let s = confirm('您还未暂存任何评论，却展开了评论区，是否立即【暂存此页评论并保存】？【否】则什么也不做\n（若不想存评，请收起评论区或取消勾选框）')
                        let obsidian = document.querySelector("#zhihu-obsidian-modal") as HTMLElement
                        let display = obsidian?.style.display
                        if (!s) {
                            showToast('❎ 取消保存');
                            if (display == "block") {
                                hideObsidianModal()
                            }
                            return 'return'
                        }
                        else {
                            const saveButton = openComment.querySelector('.save') as HTMLElement | null
                            if (!saveButton) {
                                showToast('❌ 找不到评论暂存按钮')
                                return 'return'
                            }
                            saveButton.click()
                            setTimeout(() => {
                                if (display == "block") {
                                    showToast('❎ 取消保存');
                                    hideObsidianModal()
                                    return alert('已【暂存此页评论】，由于这次是自定义文件夹保存，请再次手动保存文件。')
                                }
                                const retryButton = p.querySelector(`.zhihubackup-wrap .to-${button}`) as HTMLElement | null
                                retryButton?.click()
                            }, 1900)
                            return 'return'
                        }
                    }
                    let num_text = tip + '共 ' + comment_num + ' 条评论，已存 ' + commentsData.size + ' 条' + '\n\n'
                    if (button == 'text' || button == 'copy') {
                        // 准备添加第三种图片归宿，完全舍弃
                        [commentText, commentsImgs] = renderAllComments(commentsData, false)
                        commentText = num_text + commentText
                    }
                    else if (button == 'zip') {
                        [commentText, commentsImgs] = renderAllComments(commentsData, true)
                        commentText = num_text + commentText
                        if (commentsImgs.length) {
                            const assetsFolder = zip?.folder('assets')
                            if (!assetsFolder) throw new Error('无法创建评论资源目录')
                            const failedImages: Array<{ url: string, fileName: string }> = []
                            for (const image of commentsImgs) {
                                try {
                                    const response = await fetch(image.url)
                                    if (!response.ok) throw new Error(`HTTP ${response.status}`)
                                    const arrayBuffer = await response.arrayBuffer()
                                    assetsFolder.file(image.fileName, arrayBuffer)
                                } catch (error) {
                                    console.warn('评论图片下载失败:', image.url, error)
                                    failedImages.push(image)
                                }
                            }
                            // 下载失败时保留远程链接，避免 Markdown 指向不存在的本地文件。
                            for (const image of failedImages) {
                                commentText = commentText.split(`./assets/${image.fileName}`).join(image.url)
                            }
                        }
                    }
                }
            }
        } catch (e) {
            console.warn("评论:", e)
            alert('主要工作已完成，但是评论保存出错了')
        }
    }


    if (button == 'copy') {
        try {
            // @ts-ignore
            var copy_save_fm = GM_getValue("copy_save_fm"),
                // @ts-ignore
                copy_save_cm = GM_getValue("copy_save_cm")
        } catch (e) {
            console.warn(e)
        }
        md = TOC ? TOC.concat(parser(lex)) : parser(lex)
        if (type == "pin" && originPin) {
            md = md.concat(originPinMD) //解决保存转发的想法异常
        }
        if (copy_save_fm) {
            md = [getFrontmatter()].concat(md)//放到剪贴板，string[]
        }
        if (copy_save_cm) {
            if (await dealComments() == 'return') return;
            commentText ? commentText = '\n\n---\n\n## 评论\n\n' + commentText : 0
            if (commentText) md.push(commentText)
        }
        if (type != 'pin' && !copy_save_fm)
            return { textString: [title].concat(md).join('\n\n') }//复制内容增加标题
        else
            return { textString: md.join('\n\n') }
    }
    // ============================以下只有 text 或 zip 2种情况===========================

    if (button == 'text') {
        if (await dealComments() == 'return') return;
        commentText ? commentText = '\n\n---\n\n## 评论\n\n' + commentText : 0
        let md2: string[] = []
        if (type == "pin" && originPin) {
            md2 = originPinMD
        }
        return {
            textString: getFrontmatter() + (TOC ? TOC.join("\n\n") + '\n\n' : '') + parser(lex).join("\n\n") + md2.join("\n\n") + commentText,
            title: getFilename()
        }
    }

    if (button == 'zip') {
        //对lex的再处理，保存资产，并将lex中链接改为本地
        var { zip, localLex } = await savelex(lex)
        if (await dealComments() == 'return') return;
        if (type == "pin" && originPin) {
            md = parser(localLex).concat(md)
        }
        else md = parser(localLex)

        try {
            // @ts-ignore
            var zip_merge_cm = GM_getValue("zip_merge_cm")

            // ZIP共同解包模式下，强制合并文本和评论
            let obsidian = document.querySelector("#zhihu-obsidian-modal") as HTMLElement
            let display = obsidian?.style.display
            let btn2 = document.querySelector("#zhihu-obsidian-modal #btn-2") as HTMLElement
            if (display == "block" && btn2?.classList.contains("selected")) {
                zip_merge_cm = true
            }
        } catch (e) {
            console.warn(e)
        }
        if (zip_merge_cm) {
            if (commentText) {
                commentText = '\n\n---\n\n## 评论\n\n' + commentText
                md.push(commentText)
            }
        }
        else if (commentText)
            zip.file("comments.md", commentText)

        zip.file("index.md", getFrontmatter() + (TOC ? TOC.join("\n\n") + '\n\n' : '') + md.join("\n\n"))
    }

    return {
        zip,
        title: getFilename()
    }
}
